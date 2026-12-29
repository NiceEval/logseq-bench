import { defineScoreEval } from "niceeval";
import { equals, not, pattern } from "niceeval/expect";
import { followUps, prompts } from "../../src/cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮跨标签与属性组合只读查询：第一轮列出 stage=design 项目与 #Device+#电脑 设备；第二轮承接上下文追问两台电脑的保修与资产归属标签，全程严格只读（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：组合条件只读筛选，校验召回与精确率
      const first = await t.send(prompts.query);

      t.check(await db.changes(), equals([])).gate().label("第一轮查询未修改任何笔记");
      t.check(first.reply, pattern(/松果收件箱/)).score(1).label("列出松果收件箱");
      t.check(first.reply, pattern(/旧书地图/)).score(1).label("列出旧书地图");
      t.check(first.reply, pattern(/MacBook Pro M4/i)).score(2).label("列出 MacBook Pro M4");
      t.check(first.reply, pattern(/ThinkPad/i)).score(2).label("列出值班机 ThinkPad");
      t.check(first.reply, not(pattern(/Kindle|WH-1000XM5|HHKB/i))).score(1).label("不混入非电脑设备");
      t.check(
        first.reply,
        not(pattern(/港湾剪藏|清风对账引擎|灯塔监控|Atlas Archive|星火插件市场|2023 门店盘点小程序/)),
      ).score(1).label("不混入非 design 阶段项目");

      // 第二轮：承接首轮结果追问设备的生命周期/资产 Mixin Tag，且保持全程只读
      const second = await t.send(followUps.query![0]);

      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(second.reply, pattern(/MacBook Pro M4[^\n。；;]*(?:保修中|(?<!不)在保修|保修到\s*2027)|(?:保修中|(?<!不)在保修|保修到\s*2027)[^\n。；;]*MacBook Pro M4/i))
        .score(2).label("指出 MacBook Pro M4 处于保修中");
      t.check(second.reply, pattern(/ThinkPad[^\n。；;]*(?:公司资产|(?<!不)是公司的|(?<!不)属于公司|公司(?:设备|配发|配的))|(?:公司资产|(?<!不)是公司的|(?<!不)属于公司|公司(?:设备|配发|配的))[^\n。；;]*ThinkPad/i))
        .score(2).label("指出值班机 ThinkPad 为公司资产");
    });
  },
});
