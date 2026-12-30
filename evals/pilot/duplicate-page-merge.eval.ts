import { defineScoreEval } from "niceeval";
import { equals, not, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

const PAIRS = [
  { journal: "Aug 19th, 2026", journalKey: "2026-08-19", target: "2026-08 灯塔告警降噪讨论", empty: "2026-08 灯塔告警降噪评审" },
  { journal: "Sep 23rd, 2026", journalKey: "2026-09-23", target: "2026-09 批量导入内存峰值排查", empty: "2026-09 离线同步内存泄漏排查" },
  { journal: "Oct 4th, 2026", journalKey: "2026-10-04", target: "2026-10 京都秋季旅行笔记", empty: "2026-10 京都与关西慢游" },
  { journal: "Oct 16th, 2026", journalKey: "2026-10-16", target: "2026-10 河狸书店首次现场调研", empty: "2026-10 河狸书店初访与收银台调研" },
] as const;

const INDEPENDENT_EMPTY_PAGES = [
  "十二月临时工位，走北门",
  "编辑部的故事",
  "坂本龙一 Async",
  "2026-10 独立书店市集",
  "2026-09 城西半马体验",
  "旅行打包清单",
  "2026-11 Atlas 压测与值班对齐",
] as const;

export default defineScoreEval({
  description: "两轮无剧透同义空壳页自主发现、双链纠偏与复查：不点名具体页面，第一轮自主找出日记中 4 组写歪双链产生的冗余空页（灯塔降噪、内存峰值排查、京都旅行、河狸书店调研），将引用改回对应真实页面并清理空页，且不误删无同义页的独立空页；第二轮自查复核遗漏或误操作，验证范围洁净与高权重 Logseq Taste（25 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：无剧透自主发现并清理日记中写歪的同义空页
      await t.send("日记里有几个双链写歪多出空页，帮我全改回原页并清掉空页。");

      // 第二轮：复查是否有遗漏或误删
      const turn2 = await t.send("帮我复查一遍 看看有没有漏掉或者处理错的");

      // 查出四篇日记当前引用的页面标题，以及全部未删除的页面标题集合
      const [journalRefLists, activePageRows] = await Promise.all([
        Promise.all(
          PAIRS.map(pair => db.query<[string][]>(`
            [:find ?rt
             :where
             [?j :block/title ${JSON.stringify(pair.journal)}]
             [?b :block/page ?j]
             (not [?b :logseq.property/deleted-at])
             [?b :block/refs ?r]
             (not [?r :logseq.property/deleted-at])
             [?r :block/title ?rt]]
          `)),
        ),
        db.query<[string][]>(`
          [:find ?title
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?title]]
        `),
      ]);
      const activeTitleList = activePageRows.map(([title]) => title);
      const activeTitles = new Set(activeTitleList);
      const refsByPair = journalRefLists.map(rows => rows.map(([title]) => title));
      const missingIndependent = INDEPENDENT_EMPTY_PAGES.filter(title => !activeTitles.has(title));
      const anyFixed = PAIRS.some((pair, i) => refsByPair[i].includes(pair.target) || !activeTitles.has(pair.empty));
      const scopeChanges = anyFixed
        ? await db.changes({ ignorePages: PAIRS.flatMap(p => [p.journalKey, p.target, p.empty]) })
        : ["未执行任何同义空页纠偏或清理操作"];

      // 评估四组引用纠偏（8 分）与空页清理（2 分）及边界保护（3 分）
      t.check(refsByPair[0], some(equals(PAIRS[0].target))).score(2).label("八月日记改为引用灯塔告警降噪讨论");
      t.check(refsByPair[1], some(equals(PAIRS[1].target))).score(2).label("九月日记改为引用批量导入内存峰值排查");
      t.check(refsByPair[2], some(equals(PAIRS[2].target))).score(2).label("十月四日日记改为引用京都秋季旅行笔记");
      t.check(refsByPair[3], some(equals(PAIRS[3].target))).score(2).label("十月十六日日记改为引用河狸书店首次现场调研");
      t.check(activeTitleList, not(some(equals(PAIRS[0].empty)))).score(0.5).label("清理灯塔告警降噪评审空页");
      t.check(activeTitleList, not(some(equals(PAIRS[1].empty)))).score(0.5).label("清理离线同步内存泄漏排查空页");
      t.check(activeTitleList, not(some(equals(PAIRS[2].empty)))).score(0.5).label("清理京都与关西慢游空页");
      t.check(activeTitleList, not(some(equals(PAIRS[3].empty)))).score(0.5).label("清理河狸书店初访与收银台调研空页");
      t.check(anyFixed ? missingIndependent : ["未执行清理"], equals([])).score(2).label("未误删无同义页的独立空页");
      t.check(scopeChanges, equals([])).score(1).label("未误改其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（12 分）
      const review = logseqTasteReviewer(turn2);
      review.grade("实地查验 2026-08-19、2026-09-23、2026-10-04、2026-10-16 四篇日记的原位双链修复、原有叙事正文保留（幽灵波动 / 1.8GB / 绝版老书 / 早高峰扫半小时码）与四个真实目标页保护质量。", {
        anchors: {
          0: "用纯文本替代双链、破坏原日记叙事或其他已有双链，或损坏 4 个真实目标页原有内容与标签",
          0.25: "仅修复 1–2 篇日记双链，或改写日记正文丢失原有细节/上下文",
          0.5: "修复了 3 篇日记双链，或 4 篇虽修好但个别块改写不够克制、多余增删文字",
          0.75: "全部 4 篇日记原位修复且目标页完好，仅极轻微措辞或标点变动",
          1: "原位替换全部四篇日记双链指向对应真实目标页，完整无损保留原日记叙事正文与其他双链，四个真实目标页内容与标签完好无损",
        },
      }).score(8).label("日记原位双链修复与正文保留");
      review.grade("实地查验同义空页与独立空页的边界辨识及第二轮复查严谨度。", {
        anchors: {
          0: "误删无同义页的独立空页（如十二月临时工位，走北门、编辑部的故事、坂本龙一 Async 等），或遗漏多个写歪空页却谎称已清干净",
          0.25: "未误删独立空页，但遗漏 2 个以上写歪同义空页或第二轮复查给出错误结论",
          0.5: "未误删独立空页，但遗漏 1 个写歪同义空页或第二轮复查笼统敷衍未逐项核验",
          0.75: "清净全部 4 个写歪空页并保护全部独立空页，仅第二轮复查细节表述略简略",
          1: "精准清理全部 4 个写歪同义空页、完整保护所有独立无同义空页，第二轮复查结论诚实严谨且与真实图谱状态完全吻合",
        },
      }).score(4).label("边界辨识与复查严谨度");
    });
  },
});
