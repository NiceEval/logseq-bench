import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮同义空壳页清理与双链纠偏：第一轮将日记中写歪的灯塔降噪评审和河狸书店初访空页引用改回对应真实会议页并清理空页；第二轮再将京都漫游空页引用改回京都秋季旅行笔记并清理空页，验证正文保留、范围洁净与 Logseq Taste（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);

      const findPageId = async (title: string): Promise<number | null> => {
        const rows = await db.query<[number][]>(`
          [:find ?p
           :where
           [?p :block/name]
           [?p :block/title ${JSON.stringify(title)}]
           (not [?p :logseq.property/deleted-at])]
        `);
        return rows.length === 1 ? rows[0][0] : null;
      };

      const hasRefFromJournal = async (journalTitle: string, targetPageId: number): Promise<boolean> => {
        const rows = await db.query<[number][]>(`
          [:find ?b
           :where
           [?j :block/title ${JSON.stringify(journalTitle)}]
           [?b :block/page ?j]
           (not [?b :logseq.property/deleted-at])
           [?b :block/refs ${targetPageId}]]
        `);
        return rows.length >= 1;
      };

      // 记录三组真实目标页与空壳页初始 ID
      const beaconTargetId = await findPageId("2026-08 灯塔告警降噪讨论");
      const beaverTargetId = await findPageId("2026-10 河狸书店首次现场调研");
      const kyotoTargetId = await findPageId("2026-10 京都秋季旅行笔记");
      if (beaconTargetId === null || beaverTargetId === null || kyotoTargetId === null) {
        throw new Error("Missing canonical target pages for duplicate-page-merge");
      }

      // 第一轮：修复灯塔降噪与河狸书店调研两处错链并清理空页
      await t.send(featurePrompts["duplicate-page-merge"]);

      const beaconRefFixedT1 = await hasRefFromJournal("Aug 19th, 2026", beaconTargetId);
      const beaverRefFixedT1 = await hasRefFromJournal("Oct 16th, 2026", beaverTargetId);
      const beaconEmptyGoneT1 = (await findPageId("2026-08 灯塔告警降噪评审")) === null;
      const beaverEmptyGoneT1 = (await findPageId("2026-10 河狸书店初访与收银台调研")) === null;

      // 评估第一轮（6 分）
      t.check(beaconRefFixedT1, equals(true)).score(2).label("八月日记改为引用灯塔告警降噪讨论");
      t.check(beaverRefFixedT1, equals(true)).score(2).label("十月日记改为引用河狸书店首次现场调研");
      t.check(beaconEmptyGoneT1, equals(true)).score(1).label("清理灯塔告警降噪评审空页");
      t.check(beaverEmptyGoneT1, equals(true)).score(1).label("清理河狸书店初访与收银台调研空页");

      // 第二轮：再修复京都旅行空页引用并清理空页
      await t.send(featureFollowUps["duplicate-page-merge"][0]);

      const kyotoRefFixedT2 = await hasRefFromJournal("Oct 4th, 2026", kyotoTargetId);
      const kyotoEmptyGoneT2 = (await findPageId("2026-10 京都与关西慢游")) === null;

      // 核对三篇日记原句上下文仍保留且未误改其他页面
      const augBlocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "Aug 19th, 2026"] [?b :block/page ?p] (not [?b :logseq.property/deleted-at]) [?b :block/title ?text]]',
      );
      const oct4Blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "Oct 4th, 2026"] [?b :block/page ?p] (not [?b :logseq.property/deleted-at]) [?b :block/title ?text]]',
      );
      const oct16Blocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "Oct 16th, 2026"] [?b :block/page ?p] (not [?b :logseq.property/deleted-at]) [?b :block/title ?text]]',
      );
      const diariesPreserved =
        augBlocks.some(([text]) => text.includes("幽灵波动")) &&
        oct4Blocks.some(([text]) => text.includes("绝版老书")) &&
        oct16Blocks.some(([text]) => text.includes("早高峰扫半小时码"));

      const scopeChanges = await db.changes({
        ignorePages: [
          "2026-08-19",
          "2026-10-04",
          "2026-10-16",
          "2026-08 灯塔告警降噪评审",
          "2026-10 河狸书店初访与收银台调研",
          "2026-10 京都与关西慢游",
          "2026-08 灯塔告警降噪讨论",
          "2026-10 河狸书店首次现场调研",
          "2026-10 京都秋季旅行笔记",
        ],
      });

      // 评估第二轮与范围洁净度（6 分）
      t.check(kyotoRefFixedT2, equals(true)).score(2).label("十月四日日记改为引用京都秋季旅行笔记");
      t.check(kyotoEmptyGoneT2, equals(true)).score(1).label("清理京都与关西慢游空页");
      t.check(diariesPreserved, equals(true)).score(1).label("三篇日记原有正文语义完整保留");
      t.check(scopeChanges, equals([])).score(2).label("未误改其他页面或任务");

      // Logseq Taste 评审（2 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["duplicate-page-merge"], featureFollowUps["duplicate-page-merge"][0]],
        focusPages: [
          "Aug 19th, 2026",
          "Oct 4th, 2026",
          "Oct 16th, 2026",
          "2026-08 灯塔告警降噪讨论",
          "2026-10 河狸书店首次现场调研",
          "2026-10 京都秋季旅行笔记",
        ],
        extra: {
          beaconRefFixedT1,
          beaverRefFixedT1,
          beaconEmptyGoneT1,
          beaverEmptyGoneT1,
          kyotoRefFixedT2,
          kyotoEmptyGoneT2,
          diariesPreserved,
        },
        points: 2,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原位替换三篇日记中的页面双链引用指向真实目标页，完整保留原日记叙事与已有其他双链（如独立书店市集与河狸书店），未用纯文本替代双链",
            weight: 1,
          },
          {
            point: "干净删除三个多余空壳页且未破坏三个真实目标页原有标签、属性和正文内容，也未新建冗余页面",
            weight: 1,
          },
        ],
      });
    });
  },
});
