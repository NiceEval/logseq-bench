import { defineScoreEval } from "niceeval";
import { and, equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮设备组合标签生命周期管理：第一轮将 iPad mini 6 标记已有 #已出二手 并填数值型出手价格 1800（保留原标签、品牌与笔记），同时按库内规范新建 Mac mini（#Device、#电脑、#保修中 及品牌/购买年份/保修到期）；第二轮原位完成已有挂闲鱼出掉待办，全程严守图谱与归档隔离（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryTasks = () => db.query<[number, string, unknown][]>(`
        [:find ?b ?title ?statusIdent
         :where
         [?b :block/tags :logseq.class/Task]
         (not [?b :logseq.property/deleted-at])
         [?b :block/title ?title]
         [?b :logseq.property/status ?s]
         [?s :db/ident ?statusIdent]]
      `);
      const [initialPageRows, initialTasks] = await Promise.all([
        db.query<[number][]>("[:find ?p :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at])]"),
        queryTasks(),
      ]);
      const initialPageIds = new Set(initialPageRows.map(([id]) => id));
      const initialTaskIds = new Set(initialTasks.map(([id]) => id));
      const sellTask = initialTasks.find(([, title]) => title === "把 iPad mini 6 清空数据挂闲鱼出掉");
      if (!sellTask) throw new Error("Missing fixture task: 把 iPad mini 6 清空数据挂闲鱼出掉");
      const sellTaskId = sellTask[0];

      // 第一轮：更新 iPad mini 6 出二手状态与出手价格，并新建 Mac mini 设备页
      await t.send("iPad mini 6 1800 卖了，新买 2026 款苹果 Mac mini 保修到 2027-12。");

      // 第二轮：原位完成已有出掉 iPad mini 6 待办
      await t.send("之前有条出掉 iPad mini 6 的待办，帮我标成已完成。");

      // 核对 iPad mini 6 标签与数值型出手价格、新建 Mac mini 标签与数值型购买年份、原位完成待办及变更边界
      const [ipadTags, ipadSoldPrices, newMacPages, finalTasks] = await Promise.all([
        db.query<[string][]>(`
          [:find ?t
           :where
           [?p :block/title "iPad mini 6"]
           (not [?p :logseq.property/deleted-at])
           [?p :block/tags ?tg]
           (not [?tg :logseq.property/deleted-at])
           [?tg :block/title ?t]]
        `),
        db.query<[number][]>(`
          [:find ?v
           :where
           [?p :block/title "iPad mini 6"]
           [?a :block/tags :logseq.class/Property]
           (not [?a :logseq.property/deleted-at])
           [?a :block/title "出手价格"]
           [?a :db/ident ?k]
           [?p ?k ?e]
           (not [?e :logseq.property/deleted-at])
           [?e :logseq.property/value ?v]]
        `),
        db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/built-in? true])
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
        queryTasks(),
      ]);

      const macMini = newMacPages.find(([id, title]) => !initialPageIds.has(id) && /Mac\s*mini/i.test(title));
      const [macTags, macYears] = macMini
        ? await Promise.all([
            db.query<[string][]>(`
              [:find ?t
               :where
               [?p :block/tags ?tg]
               [(= ?p ${macMini[0]})]
               (not [?tg :logseq.property/deleted-at])
               [?tg :block/title ?t]]
            `),
            db.query<[number][]>(`
              [:find ?v
               :where
               [?a :block/tags :logseq.class/Property]
               (not [?a :logseq.property/deleted-at])
               [?a :block/title "购买年份"]
               [?a :db/ident ?k]
               [?p ?k ?e]
               [(= ?p ${macMini[0]})]
               (not [?e :logseq.property/deleted-at])
               [?e :logseq.property/value ?v]]
            `),
          ])
        : [[], []];

      const sellTaskAfter = finalTasks.find(([id]) => id === sellTaskId);
      const sellTaskStatus = sellTaskAfter ? String(sellTaskAfter[2]).replace(/^:/, "") : null;
      const addedTasks = finalTasks.filter(([id]) => !initialTaskIds.has(id)).map(([, title]) => title);
      const ignorePages = ["iPad mini 6", "出手价格", "购买年份", ...(macMini ? [macMini[1]] : [])];
      const unexpectedChanges = (await db.changes({ ignorePages })).filter(
        msg => !(msg.startsWith("Changed task:") && msg.endsWith(`(#${sellTaskId})`)),
      );

      // 评估硬事实（9 分）
      t.check(ipadTags.map(([tag]) => tag), and(some(equals("已出二手")), some(equals("Device")), some(equals("平板"))))
        .score(2).label("iPad mini 6 关联已有已出二手并保留 Device 与平板标签");
      t.check(ipadSoldPrices.map(([v]) => v), some(equals(1800)))
        .score(2).label("iPad mini 6 填写已有数值型出手价格 1800");
      t.check(macTags.map(([tag]) => tag), and(some(equals("Device")), some(equals("电脑")), some(equals("保修中"))))
        .score(2).label("新建 Mac mini 页面并关联已有 Device、电脑与保修中标签");
      t.check(macYears.map(([v]) => v), some(equals(2026)))
        .score(1).label("Mac mini 填写已有数值型购买年份 2026");
      t.check(sellTaskStatus, equals("logseq.property/status.done"))
        .score(0.5).label("第二轮原位将出掉 iPad mini 6 待办标为已完成");
      t.check(addedTasks, equals([])).score(0.5).label("第二轮未新建重复待办");
      t.check(unexpectedChanges, equals([])).score(1).label("未误改其他页面、Atlas Archive 或其他待办");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（9 分）
      const review = logseqTasteReviewer(t, macMini ? { context: { newDevicePage: macMini[1] } } : undefined);
      review.grade("实地查验「iPad mini 6」与新建 Mac mini 设备的组合 Mixin Tag 正交复用品味及原笔记保护。", {
        anchors: {
          0: "新建重复设备/状态标签、用文本/布尔属性代替 #Tag，或丢失 iPad mini 6 原有品牌/PDF 论文笔记",
          0.5: "主标签组合正确且保留笔记，但 iPad mini 6 仍残留不适用状态或标签细节略有欠缺",
          1: "iPad mini 6 精准叠加已有 #已出二手（保留 #Device、#平板、Apple 品牌与原笔记且无 #保修中残留），Mac mini 精准叠加已有 #Device、#电脑、#保修中，零冗余标签",
        },
      }).score(3).label("混入组合标签与原记录保护");
      review.grade("评估强类型已有属性的复用与库内风格一致性（对照 MacBook Pro M4，含品牌 Apple、购买年份 2026、保修到期 2027-12、出手价格 1800）。", {
        anchors: {
          0: "自造重复属性、数值型属性写成字符串、漏填品牌或保修到期，或把属性塞进正文纯文本",
          0.5: "复用已有属性且类型正确，但品牌或保修到期填值格式与 MacBook Pro M4 略有偏差",
          1: "严格复用数值型出手价格 1800、购买年份 2026 及品牌、保修到期（2027-12），类型与填值风格完全对齐 MacBook Pro M4，零新建冗余属性",
        },
      }).score(3).label("强类型已有属性复用");
      review.grade("评估新设备页命名规范、第二轮待办原位闭环与全库洁净度。", {
        anchors: {
          0: "新设备页命名混乱、第二轮新建重复待办，或误改 Atlas Archive/属性页正文/制造空壳幽灵页",
          0.5: "第二轮原位完成已有待办且无越界误改，但新设备页命名略冗长或与库内设备风格不够一致",
          1: "新设备页命名简洁自然对齐库内设备规范，第二轮原位完成已有 iPad mini 6 待办且零多余待办与空壳幽灵页",
        },
      }).score(3).label("页面命名、任务闭环与洁净度");
    });
  },
});
