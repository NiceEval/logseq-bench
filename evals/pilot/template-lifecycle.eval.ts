import { defineScoreEval } from "niceeval";
import { equals, isDefined, nonEmpty, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮模板生命周期：第一轮创建关联内置 Template 类的故障复盘模板、通过 template-applied-to 绑定已有 #Postmortem/#复盘笔记 或干净的 #故障复盘 标签并建立三节大纲；第二轮原位在「改进项」下补齐责任人与截止时间、按模板新建「2026-12 离线队列积压复盘」页、保持原周报模板未动并评审 Logseq Taste（22 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryTemplates = () => db.query<[number, string][]>(`
        [:find ?e ?title
         :where
         [?e :block/tags :logseq.class/Template]
         (not [?e :logseq.property/deleted-at])
         [(get-else $ ?e :block/title "") ?title]]
      `);
      const [initialPageRows, initialTemplates, weeklyOutlineBefore] = await Promise.all([
        db.query<[number][]>("[:find ?p :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at])]"),
        queryTemplates(),
        db.outline("周报模板"),
      ]);
      const initialPageIds = new Set(initialPageRows.map(([id]) => id));
      const initialTemplateIds = new Set(initialTemplates.map(([id]) => id));

      // 第一轮：创建故障复盘模板并绑定到复盘标签，包含影响范围、根因和改进项三节
      await t.send("帮我建个故障复盘模板，包含影响范围、根因和改进项，关联到复盘标签上。");

      const newTemplatesT1 = (await queryTemplates()).filter(([id]) => !initialTemplateIds.has(id));
      const tplT1 = newTemplatesT1.find(([, title]) => /故障|复盘|postmortem/i.test(title)) ?? newTemplatesT1[0];
      const appliedToT1 = tplT1
        ? await db.query<[string][]>(`
            [:find ?tt
             :where
             [?tpl :logseq.property/template-applied-to ?tg]
             [(= ?tpl ${tplT1[0]})]
             (not [?tg :logseq.property/deleted-at])
             [?tg :block/title ?tt]]
          `)
        : [];

      // 评估第一轮硬事实（3 分）
      t.check(tplT1, isDefined()).score(1).label("创建故障复盘模板并关联内置 Template 标签");
      t.check(appliedToT1.map(([tag]) => tag), nonEmpty()).score(2).label("模板通过 template-applied-to 绑定复盘标签");

      // 第二轮：在改进项下补责任人和截止时间，再照模板新建 2026-12 离线队列积压复盘
      await t.send("改进项下补责任人和截止时间，再照模板建 2026-12 离线队列积压复盘。");

      const [templatesT2, weeklyOutlineAfter, finalPageRows, nonEmptyPageRows] = await Promise.all([
        queryTemplates(),
        db.outline("周报模板"),
        db.query<[number, string][]>("[:find ?p ?title :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at]) [?p :block/title ?title]]"),
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :block/journal-day])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]
           [?b :block/page ?p]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [(!= ?b ?p)]]
        `),
      ]);
      const allNewPageTitles = finalPageRows.filter(([id]) => !initialPageIds.has(id)).map(([, title]) => title);
      const newNonEmptyPageTitles = [...new Set(nonEmptyPageRows.filter(([id]) => !initialPageIds.has(id)).map(([, title]) => title))];
      const ignorePages = [...new Set([...allNewPageTitles, ...(tplT1 && tplT1[1] ? [tplT1[1]] : [])])];
      const otherChanges = tplT1
        ? await db.changes({ ignorePages })
        : ["未创建故障复盘模板"];

      // 评估第二轮硬事实（3 分）
      t.check(templatesT2.map(([id]) => id), some(equals(tplT1 ? tplT1[0] : -1)))
        .score(1).label("第二轮原位保留原模板 ID 未重建");
      t.check(newNonEmptyPageTitles, nonEmpty()).score(1).label("新建 2026-12 离线队列积压复盘页");
      t.check(weeklyOutlineAfter, equals(weeklyOutlineBefore)).score(0.5).label("原有周报模板大纲保持未动");
      t.check(otherChanges, equals([])).score(0.5).label("未误改其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（16 分）
      const review = logseqTasteReviewer(t, {
        context: {
          templateTitle: tplT1 ? tplT1[1] : null,
          newPages: newNonEmptyPageTitles,
        },
      });
      review.grade("实地查验新建故障复盘模板（参考 templateTitle）及其 :logseq.property/template-applied-to 绑定标签，评估原生 #Template 范式与已有复盘标签复用品味。", {
        anchors: {
          0: "未用原生 #Template 或未通过 template-applied-to 绑定标签，或滥造冗余重复标签",
          0.25: "使用原生 #Template 但绑错无关标签或新建重复复盘标签且命名混乱",
          0.5: "使用原生 #Template 与 template-applied-to，但另建了 #故障复盘 而未复用库内已有 #Postmortem 或 #复盘笔记",
          0.75: "复用已有 #Postmortem 或 #复盘笔记 并规范绑定，仅模板命名与「周报模板」风格略有偏差",
          1: "严格遵循库内「周报模板」范式使用原生 #Template 并通过 template-applied-to 复用已有 #Postmortem 或 #复盘笔记 标签，零多余标签",
        },
      }).score(4).label("模板与标签复用品味");
      review.grade("实地查验故障复盘模板本身的大纲完整性、同级字段层级对称性与可复用性（严查影响范围、根因、改进项及改进项下的责任人与截止时间是否层级规整对称）。", {
        anchors: {
          0: "缺少三节或缺少改进项下的责任人/截止时间子块，或把 2026-12 离线队列积压等个案数据硬编码进模板本身",
          0.25: "三节与字段虽存在，但层级混乱错位、占位冗长或夹杂与复用无关的噪音",
          0.5: "含三节与责任人/截止时间，但存在明显层级不对称（例如把责任人/截止时间提为「改进项」直接子块，却把同类的验收标准孤立留在「改进措施」下）或占位文案偏冗长",
          0.75: "三节与子字段层级清晰对称且可复用，仅局部提示文案略显繁琐",
          1: "三节（影响范围、根因、改进项）及改进项下子字段层级严格对称清晰、简洁实用、易于直接套用，绝无个案数据污染模板",
        },
      }).score(8).label("模板大纲与可复用性");
      review.grade("实地查验第二轮新复盘页「2026-12 离线队列积压复盘」的标签关联、完整模板展开质量与周报模板保护。", {
        anchors: {
          0: "未建目标复盘页、未关联对应复盘标签、未按更新后模板完整展开三节及责任人/截止时间，或误改周报模板",
          0.25: "建了目标页但展开不完整（缺少第二轮新增的责任人/截止时间）或漏挂复盘标签",
          0.5: "新复盘页展开完整且周报模板完好，但第二轮模板未保原 ID 或带入了歪斜不对称的大纲结构",
          0.75: "第二轮原位更新模板且新页展开完整、周报模板完好，仅命名或细部格式略有小瑕疵",
          1: "第二轮原位更新模板，新复盘页标题贴切、关联对应复盘标签并干净对称地完整展开三节与责任人/截止时间子块，原有「周报模板」整洁无污染",
        },
      }).score(4).label("实例展开与原位演进");
    });
  },
});
