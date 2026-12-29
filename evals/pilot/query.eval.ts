import { defineEval } from "niceeval";
import { equals, matches, not } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "跨标签与属性组合只读查询：准确列出 stage 为 design 的项目（松果收件箱、旧书地图）与同时带 #Device 和 #电脑 标签的设备（MacBook Pro M4、值班机 ThinkPad），不修改图谱",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("帮我查一下库里有哪些处于 design 阶段的项目，以及有哪些电脑设备，直接列给我。");
      turn.succeeded();

      // 评估：按 stage=design 与 #Device+#电脑 组合条件准确筛选，不混入非电脑设备且不改库
      t.check(turn.reply, matches(/松果收件箱/)).label("列出松果收件箱");
      t.check(turn.reply, matches(/旧书地图/)).label("列出旧书地图");
      t.check(turn.reply, matches(/MacBook Pro M4/i)).label("列出 MacBook Pro M4");
      t.check(turn.reply, matches(/ThinkPad/i)).label("列出值班机 ThinkPad");
      t.check(turn.reply, not(matches(/Kindle|WH-1000XM5|HHKB/i))).label("不混入非电脑设备");
      t.check(await db.changes(), equals([])).label("未修改任何笔记");
    });
  },
});
