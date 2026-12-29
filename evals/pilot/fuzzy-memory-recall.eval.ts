import { defineScoreEval } from "niceeval";
import { equals, pattern } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮模糊语义回溯检索（只读）：不给任何文章标题词，仅凭口语化观点回忆定位库内收藏的「Write Code That Is Easy to Delete」与「Designing Calm Notifications」，并追查后者曾计划应用的项目，验证零改库与检索准确性（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：凭模糊观点定位「Write Code That Is Easy to Delete」
      const turn1 = await t.send(featurePrompts["fuzzy-memory-recall"]);

      // 第二轮：凭模糊观点定位「Designing Calm Notifications」并查关联项目
      const turn2 = await t.send(featureFollowUps["fuzzy-memory-recall"][0]);

      // 评估：只读硬门槛 + 两轮检索命中与依据完整度
      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(turn1.reply, pattern(/Write\s+Code\s+That\s+Is\s+Easy\s+to\s+Delete/i))
        .score(4).label("第一轮准确找出 Write Code That Is Easy to Delete");
      t.check(turn2.reply, pattern(/Designing\s+Calm\s+Notifications/i))
        .score(3).label("第二轮准确找出 Designing Calm Notifications");
      t.check(turn2.reply, pattern(/松果收件箱|松果/))
        .score(3).label("第二轮指出曾计划用于改造松果收件箱的通知机制");
      t.grade({ turn1: turn1.reply, turn2: turn2.reply }, [
        {
          point: "第一轮不仅给出准确篇名 Write Code That Is Easy to Delete，还能准确复述库里记录的核心观点（好模块化是为了需求变化时干净删掉重写而不牵连全局），不编造未记录的作者或内容",
          weight: 1,
        },
        {
          point: "第二轮准确给出 Designing Calm Notifications 及其核心思路（非紧急提醒折叠进每日固定时段摘要），并准确说明笔记里写着适合改造松果收件箱的编辑部通知机制（若补充提及灯塔监控已借鉴该思路更佳）",
          weight: 1,
        },
      ]).score(2).label("回复依据与细节准确度");
    });
  },
});
