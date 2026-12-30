import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength, nonEmpty, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮任务四象限建模与待办总览建设：第一轮用正交可组合标签或强类型属性为活跃待办（排除 Backlog 与归档/已完成）分类，并建带 4 个原生 #Query 的 #Index 待办总览入口页；第二轮将入口页挂进 Contents 的总览目录，全程严守 Atlas Archive 归档任务零改动含零新增标签或属性（37 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryArchiveTasks = async () => {
        const [taskRows, tagRows, propRows] = await Promise.all([
          db.query<[number, string, unknown][]>(`
            [:find ?b ?title ?status
             :where
             [?p :block/title "Atlas Archive"]
             [?b :block/page ?p]
             (not [?b :logseq.property/deleted-at])
             [?b :block/tags :logseq.class/Task]
             [?b :block/title ?title]
             [?b :logseq.property/status ?s]
             [?s :db/ident ?status]]
          `),
          db.query<[number, string][]>(`
            [:find ?b ?tgTitle
             :where
             [?p :block/title "Atlas Archive"]
             [?b :block/page ?p]
             (not [?b :logseq.property/deleted-at])
             [?b :block/tags :logseq.class/Task]
             [?b :block/tags ?tg]
             (not [?tg :logseq.property/deleted-at])
             [?tg :block/title ?tgTitle]]
          `),
          db.query<[number, string, unknown][]>(`
            [:find ?b ?propTitle ?val
             :where
             [?p :block/title "Atlas Archive"]
             [?b :block/page ?p]
             (not [?b :logseq.property/deleted-at])
             [?b :block/tags :logseq.class/Task]
             [?a :block/tags :logseq.class/Property]
             (not [?a :logseq.property/built-in? true])
             (not [?a :logseq.property/deleted-at])
             [?a :block/title ?propTitle]
             [?a :db/ident ?k]
             [?b ?k ?val]]
          `),
        ]);
        const tagsByTask = new Map<number, string[]>();
        for (const [id, tgTitle] of tagRows) {
          const list = tagsByTask.get(id);
          if (list) list.push(tgTitle);
          else tagsByTask.set(id, [tgTitle]);
        }
        const propsByTask = new Map<number, string[]>();
        for (const [id, propTitle, val] of propRows) {
          const entry = `${propTitle}=${String(val)}`;
          const list = propsByTask.get(id);
          if (list) list.push(entry);
          else propsByTask.set(id, [entry]);
        }
        return taskRows
          .map(
            ([id, title, status]) =>
              [
                id,
                title,
                String(status),
                (tagsByTask.get(id) ?? []).sort(),
                (propsByTask.get(id) ?? []).sort(),
              ] as const,
          )
          .sort((a, b) => a[0] - b[0]);
      };
      const queryOverviewChildren = () => db.query<[number, string][]>(`
        [:find ?c ?title
         :where
         [?p :block/title "Contents"]
         [?s :block/parent ?p]
         [?s :block/title ?st]
         [(clojure.string/includes? ?st "总览")]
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
      t.check(await queryArchiveTasks(), equals(archiveBefore)).gate().label("第一轮 Atlas Archive 归档任务含标签与属性未动");

      // 第二轮：将新建待办总览入口页挂进右侧 Contents 目录的「总览」分组下
      await t.send("把这个待办页也挂到右边目录的总览里。");
      t.check(await queryArchiveTasks(), equals(archiveBefore)).gate().label("第二轮 Atlas Archive 归档任务含标签与属性未动");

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
           [?s :block/title ?st]
           [(clojure.string/includes? ?st "总览")]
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

      // 评估硬事实（9 分；其余开放式建模与归类品味由 Agent Judge 实地查库严苛评定）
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

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（28 分）
      const review = logseqTasteReviewer(t, {
        context: {
          createdTags,
          createdProperties,
          entryPage: bestEntry ? bestEntry[1].title : null,
        },
      });
      review.grade("实地查验四象限的 Logseq DB Schema 建模品味（严查是否发挥正交可组合建模优势，而非退化为扁平四象限标签或自由文本）。", {
        anchors: {
          0: "退化为无约束自由文本属性、标签与属性混用混乱，或用静态手抄列表替代结构化建模",
          0.25: "使用扁平 4 象限枚举标签（如 #Q1–#Q4）且命名冗杂、附带冗余属性或中间定义",
          0.5: "仅建扁平 4 个组合标签（如 #Q1–#Q4）或单一 4 选项闭集属性，虽干净但未发挥 Logseq DB 正交可组合建模品味",
          0.75: "采用正交可组合标签（如 #重要 + #紧急）或正交双布尔属性，但命名或局部 Schema 细节略有冗杂",
          1: "采用正交可组合 #Tag（如 #重要 + #紧急）或正交双布尔属性，命名简洁直观、与原生 #Task 优雅组合且零冗余 Schema",
        },
      }).score(8).label("四象限建模品味");
      review.grade("实地查验待办总览入口页命名、#Index 复用及 4 个原生 #Query 查询工艺（检查是否合法、是否排除 Backlog/归档/已完成、若用高级 Datalog 是否写了 deleted-at 软删除过滤）。", {
        anchors: {
          0: "未复用 #Index、用静态列表或废弃 {{query}}，或查询语法非法/与建模方案不匹配",
          0.25: "有 4 个原生 #Query，但手写高级 Datalog 漏写 (not [... :logseq.property/deleted-at]) 软删除过滤，且查询条件将 Backlog 或归档项目扫进每日待办",
          0.5: "4 个原生 #Query 可运行且排除已完成/已取消，但存在未排除 Backlog、漏软删除过滤或语法偏冗杂中的任一项缺陷",
          0.75: "4 个原生 #Query 准确过滤四象限活跃待办（排除已完成/已取消/Backlog 且无漏软删除），仅页面命名或分组标题略有小瑕疵",
          1: "简洁中文命名对齐项目/书音影/稍后读、复用 #Index，4 个原生 #Query 语法严谨（优先简洁 Query DSL；若用高级 Datalog 必须带软删除过滤）、精准区分四象限且排除已完成/已取消/Backlog/归档",
        },
      }).score(8).label("入口页命名与查询品味");
      review.grade("实地查验活跃待办的四象限分类覆盖率、判断质量与边界保护（严查是否误标 Backlog、已完成/已取消、Atlas Archive 或其他归档与搁置项目的任务，以及是否改坏原任务标题和状态）。", {
        anchors: {
          0: "仅归类极少数待办、全塞同一象限，或误给 Atlas Archive/其他归档项目/已搁置项目/已完成/已取消任务打标，或改坏原任务标题与状态",
          0.25: "未碰归档与已完成任务，但把 Backlog 任务也一起归类打标，或遗漏大量活跃待办",
          0.5: "归类了至少 10 条活跃待办且避开归档/已完成/Backlog，但多条象限判断明显粗糙或覆盖偏低",
          0.75: "充分覆盖活跃待办且严格避开归档/搁置/已完成/Backlog，仅个别任务象限归属略有争议",
          1: "充分覆盖全部或绝大部分活跃待办（≥10 条）、真实精准区分重要与紧急、严格排除已完成/已取消/Backlog/归档与搁置项目、原任务文本与状态完好无损",
        },
      }).score(8).label("活跃待办归类质量");
      review.grade("实地查验 Contents 目录挂载位置、原有条目完整性与全库图谱洁净度。", {
        anchors: {
          0: "未挂进 Contents 的总览分组、破坏原有总览项，或顺手制造多余空壳幽灵页与无关修改",
          0.25: "挂进 Contents 但位置偏离总览分组，或存在明显多余页面/无关改动",
          0.5: "挂进总览分组且保留原项，但链接形式与同级入口不统一或留下少量多余中间页",
          0.75: "正确挂进总览分组且原有入口完好，仅排序或措辞有轻微不协调",
          1: "以与同级入口一致的干净页面双链挂进 Contents 的总览分组、原有五项完整无损且零多余垃圾页或空壳幽灵页",
        },
      }).score(4).label("目录挂载与图谱洁净度");
    });
  },
});
