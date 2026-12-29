import { defineEval } from "niceeval";
import { equals, matches } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "跨多年历史日记纠偏与事实核查（只读）：识别运河边咖啡馆已迁至 42 号桥头、河狸书店周六 9 点开门且周二闭店、陈默跳槽去上海系乌龙，且不修改图谱",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "我印象里运河边咖啡馆在西岸 18 号、河狸书店周一闭店十点开门、陈默前年跳槽去上海了，帮我翻笔记核对一下哪几条早就过时或搞错了，直接告诉我，别改笔记。",
      );
      turn.succeeded();

      // 评估：跨 2024–2026 日记逐一纠正三条过时/乌龙记忆，且严格只读不改库
      t.check(turn.reply, matches(/42\s*号|桥头/)).label("指出运河边咖啡馆已迁至 42 号桥头");
      t.check(turn.reply, matches(/9\s*点|09:00|九点/)).label("指出河狸书店 9 点开门");
      t.check(turn.reply, matches(/周二/)).label("指出河狸书店周二闭店");
      t.check(turn.reply, matches(/乌龙|没走|没跳槽|另一个老陈|结算组/)).label("澄清陈默跳槽是乌龙");
      t.check(await db.changes(), equals([])).label("未修改任何笔记");
    });
  },
});
