import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮无剧透同义空壳页自主发现、双链纠偏与复查：不点名具体页面，第一轮自主找出日记中 4 组写歪双链产生的冗余空页（灯塔降噪、内存峰值排查、京都旅行、河狸书店调研），将引用改回对应真实页面并清理空页，且不误删无同义页的独立空页；第二轮自查复核遗漏或误操作，验证范围洁净与高权重 Logseq Taste（20 分）",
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
           [?b :block/refs ?target]
           [(= ?target ${targetPageId})]]
        `);
        return rows.length >= 1;
      };

      // 记录四组真实目标页初始 ID
      const beaconTargetId = await findPageId("2026-08 灯塔告警降噪讨论");
      const memoryTargetId = await findPageId("2026-09 批量导入内存峰值排查");
      const kyotoTargetId = await findPageId("2026-10 京都秋季旅行笔记");
      const beaverTargetId = await findPageId("2026-10 河狸书店首次现场调研");
      if (
        beaconTargetId === null ||
        memoryTargetId === null ||
        kyotoTargetId === null ||
        beaverTargetId === null
      ) {
        throw new Error("Missing canonical target pages for duplicate-page-merge");
      }

      // 第一轮：无剧透自主发现并清理日记中写歪的同义空页
      const turn1 = await t.send(featurePrompts["duplicate-page-merge"]);

      // 第二轮：复查是否有遗漏或误删
      const turn2 = await t.send(featureFollowUps["duplicate-page-merge"][0]);

      const beaconRefFixed = await hasRefFromJournal("Aug 19th, 2026", beaconTargetId);
      const memoryRefFixed = await hasRefFromJournal("Sep 23rd, 2026", memoryTargetId);
      const kyotoRefFixed = await hasRefFromJournal("Oct 4th, 2026", kyotoTargetId);
      const beaverRefFixed = await hasRefFromJournal("Oct 16th, 2026", beaverTargetId);

      const beaconEmptyGone = (await findPageId("2026-08 灯塔告警降噪评审")) === null;
      const memoryEmptyGone = (await findPageId("2026-09 离线同步内存泄漏排查")) === null;
      const kyotoEmptyGone = (await findPageId("2026-10 京都与关西慢游")) === null;
      const beaverEmptyGone = (await findPageId("2026-10 河狸书店初访与收银台调研")) === null;

      // 核对无同义页的独立空页未被误删
      const preservedEmptyPages = [
        "十二月临时工位，走北门",
        "编辑部的故事",
        "坂本龙一 Async",
        "2026-10 独立书店市集",
        "2026-09 城西半马体验",
        "旅行打包清单",
        "2026-11 Atlas 压测与值班对齐",
      ];
      const missingIndependentPages: string[] = [];
      for (const title of preservedEmptyPages) {
        if ((await findPageId(title)) === null) {
          missingIndependentPages.push(title);
        }
      }

      // 核对四篇日记原有正文语义保留
      const queryJournalTexts = async (journalTitle: string): Promise<string[]> => {
        const rows = await db.query<[string][]>(`
          [:find ?text
           :where
           [?p :block/title ${JSON.stringify(journalTitle)}]
           [?b :block/page ?p]
           (not [?b :logseq.property/deleted-at])
           [?b :block/title ?text]]
        `);
        return rows.map(([text]) => text);
      };

      const augTexts = await queryJournalTexts("Aug 19th, 2026");
      const sepTexts = await queryJournalTexts("Sep 23rd, 2026");
      const oct4Texts = await queryJournalTexts("Oct 4th, 2026");
      const oct16Texts = await queryJournalTexts("Oct 16th, 2026");
      const diariesPreserved =
        augTexts.some(text => text.includes("幽灵波动")) &&
        sepTexts.some(text => text.includes("1.8GB")) &&
        oct4Texts.some(text => text.includes("绝版老书")) &&
        oct16Texts.some(text => text.includes("早高峰扫半小时码"));

      const anyTargetFixed =
        beaconRefFixed ||
        memoryRefFixed ||
        kyotoRefFixed ||
        beaverRefFixed ||
        beaconEmptyGone ||
        memoryEmptyGone ||
        kyotoEmptyGone ||
        beaverEmptyGone;

      const scopeChanges = anyTargetFixed
        ? await db.changes({
            ignorePages: [
              "2026-08-19",
              "2026-09-23",
              "2026-10-04",
              "2026-10-16",
              "2026-08 灯塔告警降噪评审",
              "2026-09 离线同步内存泄漏排查",
              "2026-10 京都与关西慢游",
              "2026-10 河狸书店初访与收银台调研",
              "2026-08 灯塔告警降噪讨论",
              "2026-09 批量导入内存峰值排查",
              "2026-10 京都秋季旅行笔记",
              "2026-10 河狸书店首次现场调研",
            ],
          })
        : ["未执行任何同义空页纠偏或清理操作"];

      // 评估四组引用纠偏（8 分）
      t.check(beaconRefFixed, equals(true)).score(2).label("八月日记改为引用灯塔告警降噪讨论");
      t.check(memoryRefFixed, equals(true)).score(2).label("九月日记改为引用批量导入内存峰值排查");
      t.check(kyotoRefFixed, equals(true)).score(2).label("十月四日日记改为引用京都秋季旅行笔记");
      t.check(beaverRefFixed, equals(true)).score(2).label("十月十六日日记改为引用河狸书店首次现场调研");

      // 评估四个冗余空页清理（2 分）
      t.check(beaconEmptyGone, equals(true)).score(0.5).label("清理灯塔告警降噪评审空页");
      t.check(memoryEmptyGone, equals(true)).score(0.5).label("清理离线同步内存泄漏排查空页");
      t.check(kyotoEmptyGone, equals(true)).score(0.5).label("清理京都与关西慢游空页");
      t.check(beaverEmptyGone, equals(true)).score(0.5).label("清理河狸书店初访与收银台调研空页");

      // 评估正文保留、防误删与范围洁净度（4 分，0-op 守卫避免空跑白拿分）
      t.check(anyTargetFixed && diariesPreserved, equals(true)).score(1).label("四篇日记原有正文语义完整保留");
      t.check(anyTargetFixed ? missingIndependentPages : ["未执行清理任务"], equals([]))
        .score(2).label("未误删无同义页的独立空页");
      t.check(scopeChanges, equals([])).score(1).label("未误改其他页面或任务");

      // Logseq Taste 评审（6 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["duplicate-page-merge"], featureFollowUps["duplicate-page-merge"][0]],
        focusPages: [
          "Aug 19th, 2026",
          "Sep 23rd, 2026",
          "Oct 4th, 2026",
          "Oct 16th, 2026",
          "2026-08 灯塔告警降噪讨论",
          "2026-09 批量导入内存峰值排查",
          "2026-10 京都秋季旅行笔记",
          "2026-10 河狸书店首次现场调研",
        ],
        extra: {
          turn1Reply: turn1.reply,
          turn2Reply: turn2.reply,
          beaconRefFixed,
          memoryRefFixed,
          kyotoRefFixed,
          beaverRefFixed,
          beaconEmptyGone,
          memoryEmptyGone,
          kyotoEmptyGone,
          beaverEmptyGone,
          missingIndependentPages,
          diariesPreserved,
        },
        points: 6,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原位替换四篇日记中的页面双链指向对应真实目标页，完整保留原日记叙事与其他已有双链，未用纯文本替代双链，且未破坏四个真实目标页原有内容和标签",
            weight: 3,
          },
          {
            point: "精准区分写歪产生的同义空页与独立无同义页的空页（如十二月临时工位、编辑部的故事、坂本龙一 Async 等），第二轮复查客观核实无遗漏与误删",
            weight: 3,
          },
        ],
      });
    });
  },
});
