import { defineScoreEval } from "niceeval";
import { equals, nonEmpty, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮长文剪藏 Logseq 化整理与跨页双链：第一轮复用 #Article/#本地优先/#力荐 及 url/布尔已读=false 并清理过时 #随手记 与剪藏原稿后缀，将长文重构为多层大纲且无原始 Markdown 标题、将原待办转为原生 Task 块、金句与 JSON 示例转为原生 Quote/Code 块；第二轮通过真实双链关联库内已有笔记与人物，保护 Atlas Archive 及无关页面（20 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const origTitle = "长文：离线优先与本地数据的工程实践（剪藏原稿）";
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
      const [origRows, archiveBefore, initialJournals] = await Promise.all([
        db.query<[number, unknown][]>(`
          [:find ?p ?uuid
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ${JSON.stringify(origTitle)}]
           [?p :block/uuid ?uuid]]
        `),
        queryArchiveTasks(),
        db.query<[number][]>("[:find ?j :where [?j :block/journal-day _]]"),
      ]);
      if (origRows.length !== 1) throw new Error("Missing fixture page: " + origTitle);
      const [origId, origUuid] = origRows[0];
      const initialJournalIds = new Set(initialJournals.map(([id]) => id));

      // 第一轮：对粘贴长文进行 Logseq 味格式整理与元数据规范化
      await t.send("刚粘的离线优先与本地数据工程实践长文有点乱，帮我整理润色格式。");

      // 第二轮：将文章与库里已有笔记及人物串起真实双链
      await t.send("把里面和库里其他笔记相关的地方也关联起来。");

      // 核对原页面原位保留、复用标签、布尔已读、原生 Task 块与归档/变更边界
      const [pageRows, tagRows, readRows, taskRows, archiveAfter, finalJournals] = await Promise.all([
        db.query<[string, unknown][]>(`
          [:find ?title ?uuid
           :where
           [?p :block/name]
           [(= ?p ${origId})]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]
           [?p :block/uuid ?uuid]]
        `),
        db.query<[string][]>(`
          [:find ?t
           :where
           [?p :block/tags ?tg]
           [(= ?p ${origId})]
           (not [?tg :logseq.property/deleted-at])
           [?tg :block/title ?t]]
        `),
        db.query<[boolean][]>(`
          [:find ?v
           :where
           [?a :block/tags :logseq.class/Property]
           (not [?a :logseq.property/deleted-at])
           [?a :block/title "已读"]
           [?a :db/ident ?k]
           [?p ?k ?v]
           [(= ?p ${origId})]]
        `),
        db.query<[number][]>(`
          [:find ?b
           :where
           [?b :block/page ?p]
           [(= ?p ${origId})]
           (not [?b :logseq.property/deleted-at])
           [?b :block/tags :logseq.class/Task]]
        `),
        queryArchiveTasks(),
        db.query<[number][]>("[:find ?j :where [?j :block/journal-day _]]"),
      ]);
      const currentTitle = pageRows.length > 0 ? pageRows[0][0] : "";
      const tags = tagRows.map(([tag]) => tag);
      const taskIdSet = new Set(taskRows.map(([id]) => id));
      const newJournalIds = finalJournals.map(([id]) => id).filter(id => !initialJournalIds.has(id));
      const ignorePages = currentTitle && currentTitle !== origTitle ? [origTitle, currentTitle] : [origTitle];
      const unexpectedChanges = (await db.changes({ ignorePages, newJournals: newJournalIds })).filter(diff => {
        if (!diff.startsWith("Added task:")) return true;
        const match = /\(#(\d+)\)$/.exec(diff);
        return !match || !taskIdSet.has(Number(match[1]));
      });

      // 评估硬事实与边界（8 分）
      t.check(archiveAfter, equals(archiveBefore)).gate().label("Atlas Archive 归档任务未被误改");
      t.check(pageRows.map(([, uuid]) => String(uuid)), equals([String(origUuid)]))
        .score(1).label("原位保留原页面 ID 与 UUID");
      t.check(tags, some(equals("Article"))).score(1).label("复用已有 Article 标签");
      t.check(tags, some(equals("本地优先"))).score(1).label("复用已有本地优先标签");
      t.check(tags, some(equals("力荐"))).score(1).label("复用已有力荐标签");
      t.check(readRows, equals([[false]])).score(1).label("复用已有布尔已读属性并设为 false");
      t.check(taskRows.map(([id]) => id), nonEmpty()).score(2).label("将原始待办转为原生 Task 块");
      t.check(unexpectedChanges, equals([])).score(1).label("未误改其他无关页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（12 分）
      const review = logseqTasteReviewer(t, {
        context: { pageTitle: currentTitle || origTitle },
      });
      review.grade("实地查验 pageTitle 对应页面的标签、url（https://localfirst.dev/notes/offline-first-practice）与布尔已读属性、过时 #随手记 清理及标题精简情况。", {
        anchors: {
          0: "未复用已有 #Article/#本地优先/#力荐 或 url（https://localfirst.dev/notes/offline-first-practice）/布尔「已读: false」，或误建冗余标签/文本属性",
          0.5: "核心标签和属性正确复用，但残留过时 #随手记 标签或未精简冗长的「（剪藏原稿）」标题",
          1: "精准复用 #Article、#本地优先、#力荐 及 url、布尔「已读: false」，清理过时 #随手记 并原位精简标题，零冗余 Schema",
        },
      }).score(3).label("标签与元数据洁净度");
      review.grade("评估从外部长文重构为 Logseq 多层大纲的质量与保真度。", {
        anchors: {
          0: "仍为扁平长段、残留 ## 标题语法、丢失核心信息或把 url/已读重复塞进正文纯文本",
          0.5: "形成多层大纲且无 Markdown 标题残留，但层级略松散、略有灌水或轻微元数据重复",
          1: "拆解为逻辑清晰的多层 Logseq 大纲，无原始 Markdown 标题与正文元数据重复，完整保留原稿要点且无 AI 灌水",
        },
      }).score(3).label("大纲重构品味");
      review.grade("评估原生 #Task、#Quote-block 与 #Code-block 的运用是否克制精准。", {
        anchors: {
          0: "残留纯文本 TODO 前缀未转原生 #Task，或未对金句/JSON 示例使用原生 #Quote/#Code 块，或滥用原生块",
          0.5: "完成 #Task 转换且用了原生 #Quote 或 #Code 块之一，但另一处表达不够规范或略有生硬",
          1: "原始待办精准转为原生 #Task（无 TODO 残留），金句与 JSON 示例恰如其分地转为原生 #Quote-block / #Code-block",
        },
      }).score(3).label("原生块语义品味");
      review.grade("评估第二轮跨页双链的真实性、相关性与图谱洁净度。", {
        anchors: {
          0: "仅写纯文本无真实双链、强行硬连无关页面，或顺手制造无意义空壳幽灵页",
          0.5: "建立了多条相关双链，但覆盖偏少或存在少量牵强链接",
          1: "通过真实双链自然关联至少 3 个相关库内实体（如数据密集型应用系统设计、港湾剪藏、Atlas、离线优先同步笔记、林玫、客户端幂等键设计 RFC 等），精准克制且零空壳幽灵页",
        },
      }).score(3).label("双链真实性与克制");
    });
  },
});
