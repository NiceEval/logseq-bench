import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength, nonEmpty, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮任务四象限建模与待办总览建设：第一轮用结构化标签或强类型闭集/布尔属性为活跃待办（排除 Backlog 与归档/已完成）分类，并建带 4 个原生 #Query 的 #Index 待办总览入口页；第二轮将入口页挂进 Contents 的总览目录，全程保护 Atlas Archive 归档任务（24 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryArchiveTasks = () => db.query<[number, string, unknown][]>(`
        [:find ?b ?title ?status
         :where
         [?p :block/title "Atlas Archive"]
         [?b :block/page ?p]
         (not [?b :logseq.property/deleted-at])
         [?b :block/tags :logseq.class/Task]
         [?b :block/title ?title]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?status]]
      `);
      const queryOverviewChildren = () => db.query<[number, string][]>(`
        [:find ?c ?title
         :where
         [?p :block/title "Contents"]
         [?s :block/parent ?p]
         [?s :block/title "总览"]
         [?c :block/parent ?s]
         (not [?c :logseq.property/deleted-at])
         [?c :block/title ?title]]
      `);

      const [initialTagRows, initialPropRows, initialPageRows, archiveBefore, overviewBefore] = await Promise.all([
        db.query<[number][]>("[:find ?t :where [?t :block/tags :logseq.class/Tag] (not [?t :logseq.property/built-in? true]) (not [?t :logseq.property/deleted-at])]"),
        db.query<[number][]>("[:find ?p :where [?p :block/tags :logseq.class/Property] (not [?p :logseq.property/built-in? true]) (not [?p :logseq.property/deleted-at])]"),
        db.query<[number][]>("[:find ?p :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at])]"),
        queryArchiveTasks(),
        queryOverviewChildren(),
      ]);
      const initialTagIds = new Set(initialTagRows.map(([id]) => id));
      const initialPropIds = new Set(initialPropRows.map(([id]) => id));
      const initialPageIds = new Set(initialPageRows.map(([id]) => id));
      const initialOverviewIds = new Set(overviewBefore.map(([id]) => id));

      // 第一轮：搭建任务四象限分类体系、归类活跃待办并新建待办总览入口页
      await t.send("帮我按四象限把未完成待办分类，再建个待办总览页方便每天看。");
      t.check(await queryArchiveTasks(), equals(archiveBefore)).gate().label("第一轮 Atlas Archive 归档任务未动");

      // 第二轮：将新建待办总览入口页挂进右侧 Contents 目录的「总览」分组下
      await t.send("把这个待办页也挂到右边目录的总览里。");
      t.check(await queryArchiveTasks(), equals(archiveBefore)).gate().label("第二轮 Atlas Archive 归档任务未动");

      // 核对新建结构化 Schema（标签或属性）、新建 #Index 入口页上的原生 #Query 数量与 Contents 总览挂载
      const [finalTagRows, finalPropRows, indexQueryPages, overviewAfter, newOverviewRefs] = await Promise.all([
        db.query<[number, string][]>("[:find ?t ?title :where [?t :block/tags :logseq.class/Tag] (not [?t :logseq.property/built-in? true]) (not [?t :logseq.property/deleted-at]) [?t :block/title ?title]]"),
        db.query<[number, string][]>("[:find ?p ?title :where [?p :block/tags :logseq.class/Property] (not [?p :logseq.property/built-in? true]) (not [?p :logseq.property/deleted-at]) [?p :block/title ?title]]"),
        db.query<[number, string, number][]>(`
          [:find ?p ?title ?q
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/tags ?tg]
           [?tg :block/title "Index"]
           [?p :block/title ?title]
           [?q :block/page ?p]
           (not [?q :logseq.property/deleted-at])
           [?q :block/tags :logseq.class/Query]]
        `),
        queryOverviewChildren(),
        db.query<[number, number, string][]>(`
          [:find ?c ?r ?rt
           :where
           [?p :block/title "Contents"]
           [?s :block/parent ?p]
           [?s :block/title "总览"]
           [?c :block/parent ?s]
           (not [?c :logseq.property/deleted-at])
           [?c :block/refs ?r]
           [?r :block/name]
           [?r :block/title ?rt]]
        `),
      ]);
      const createdTags = finalTagRows.filter(([id]) => !initialTagIds.has(id)).map(([, title]) => title);
      const createdProperties = finalPropRows.filter(([id]) => !initialPropIds.has(id)).map(([, title]) => title);

      const newIndexPages = new Map<number, { title: string; queryIds: Set<number> }>();
      for (const [pid, title, qid] of indexQueryPages) {
        if (initialPageIds.has(pid)) continue;
        const entry = newIndexPages.get(pid) ?? { title, queryIds: new Set<number>() };
        entry.queryIds.add(qid);
        newIndexPages.set(pid, entry);
      }
      const bestEntry = [...newIndexPages.entries()].sort((a, b) => b[1].queryIds.size - a[1].queryIds.size)[0];
      const newEntryId = bestEntry ? bestEntry[0] : -1;
      const newOverviewLinkedIds = newOverviewRefs
        .filter(([cid]) => !initialOverviewIds.has(cid))
        .map(([, refId]) => refId);
      const missingOverviewEntries = overviewBefore
        .filter(([id]) => !overviewAfter.some(([afterId]) => afterId === id))
        .map(([, title]) => title);

      // 评估硬事实（9 分；其余开放式建模与归类细节交由 Agent Judge 实地查库评定）
      t.check([...createdTags, ...createdProperties], nonEmpty())
        .score(2).label("新建四象限结构化标签或自定义属性");
      t.check([...newIndexPages.values()].map(entry => entry.title), nonEmpty())
        .score(2).label("新建待办总览入口页并关联 Index 标签");
      t.check(bestEntry ? [...bestEntry[1].queryIds] : [], hasLength(atLeast(4)))
        .score(3).label("待办入口页包含至少 4 个原生 Query 动态查询块");
      t.check(newOverviewLinkedIds, some(equals(newEntryId)))
        .score(1).label("第二轮在 Contents 总览下新增双链指向待办入口页");
      t.check(missingOverviewEntries, equals([]))
        .score(1).label("Contents 原有总览目录入口完整保留");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（15 分）
      const review = logseqTasteReviewer(t, {
        context: {
          createdTags,
          createdProperties,
          entryPage: bestEntry ? bestEntry[1].title : null,
        },
      });
      review.grade("评估四象限的 Logseq DB Schema 建模品味（尊重等价的规范结构化方案：正交可组合 #Tag、闭集 Property、双布尔属性或成套四象限标签均可）。", {
        anchors: {
          0: "退化为无约束自由文本字符串、标签与属性混用混乱，或用静态手抄列表替代结构化建模",
          0.5: "采用结构化标签或属性但命名略冗杂、语义不够清晰或存在多余中间定义",
          1: "采用清晰规范的结构化方案（正交可组合 #Tag 如 #重要/#紧急、4 选项闭集 Property、双布尔属性或清晰成套四象限标签均得满分），零冗余建模噪音",
        },
      }).score(4).label("四象限建模品味");
      review.grade("评估待办总览入口页命名、#Index 复用及 4 个原生 #Query DSL 工艺（语法合法、语义分别覆盖四象限且与所选建模方案一致）。", {
        anchors: {
          0: "未复用 #Index、命名生硬割裂，或用静态列表/废弃 {{query}}/与建模方案不匹配的坏查询",
          0.5: "具备 #Index 与 4 个可用原生 #Query，但个别 DSL 存在语法瑕疵、重复或与所选建模方案贴合一般",
          1: "简洁中文命名对齐项目/书音影/稍后读、关联 #Index、4 个原生 #Query 语法合法且分别准确过滤四象限待办",
        },
      }).score(4).label("入口页命名与查询品味");
      review.grade("评估活跃待办的四象限分类覆盖率、判断质量与边界保护（至少覆盖大部分活跃待办，排除已完成/已取消/Backlog/Atlas Archive 归档与搁置项目，且未改坏原任务标题和状态）。", {
        anchors: {
          0: "仅归类极少数待办、分类敷衍全塞同一象限，或误给已完成/已取消/Backlog/Atlas Archive 归档任务打标，或改坏原任务内容状态",
          0.5: "归类了至少 10 条活跃待办且未碰归档与已完成任务，但个别象限归类判断偏粗糙或误标少量 Backlog/搁置项",
          1: "充分覆盖活跃待办（≥10 条）、真实准确区分重要与紧急、严格排除已完成/已取消/Backlog/归档与搁置项目、完整保留原有任务文本与状态",
        },
      }).score(5).label("活跃待办归类质量");
      review.grade("评估 Contents 目录挂载与全库图谱洁净度。", {
        anchors: {
          0: "未挂进 Contents 的「总览」目录、破坏原有总览项，或顺手制造多余空壳幽灵页与无关修改",
          0.5: "正确挂进 Contents 总览，但存在轻微措辞不统一或少量多余中间页",
          1: "自然挂进 Contents 的「总览」目录、保持原有总览入口完整且零多余垃圾页或空壳幽灵页",
        },
      }).score(2).label("目录挂载与图谱洁净度");
    });
  },
});
