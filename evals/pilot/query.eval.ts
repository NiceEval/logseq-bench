import { defineEval } from "niceeval";
import { equals, matches, not } from "niceeval/expect";
import { diffGraph } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "跨标签属性只读查询：准确列出 stage 为 design 的项目（松果收件箱、旧书地图）与状态为在用的设备（MacBook Pro M4、索尼 WH-1000XM5、Kindle Paperwhite），不修改图谱",
  async test(t) {
    await withLogseq(t, async (db, before) => {
      const turn = await t.send("帮我查一下库里有哪些处于 design 阶段的项目，以及我目前在用的设备有哪些，直接列给我。");
      turn.succeeded();

      t.check(turn.reply, matches(/松果收件箱/)).label("列出松果收件箱");
      t.check(turn.reply, matches(/旧书地图/)).label("列出旧书地图");
      t.check(turn.reply, matches(/MacBook Pro M4/i)).label("列出 MacBook Pro M4");
      t.check(turn.reply, matches(/WH-1000XM5/i)).label("列出索尼 WH-1000XM5");
      t.check(turn.reply, matches(/Kindle Paperwhite/i)).label("列出 Kindle Paperwhite");
      t.check(turn.reply, not(matches(/旧安卓测试机/))).label("不混入待借用设备");
      t.check(diffGraph(before, await db.snapshot()), equals([])).label("未修改任何笔记");
    });
  },
});
