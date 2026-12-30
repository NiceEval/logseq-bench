import { defineScoreEval } from "niceeval";
import { equals, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮跨多年日记覆盖与断档审计（只读）：第一轮统计 2019 至 2026 各年日记篇数并准确识别 2021 年完全断档；第二轮核实断档年份留有「2021 年终总结」并概括当年核心经历与教训，验证零改库与统计严谨性（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：按年份统计日记数量并找出断档年份
      const turn1 = await t.send("帮我数一下库里每年各有几篇日记 哪一年一篇都没写");

      // 第二轮：查断档年份是否有年终总结并概括当年主要经历
      const turn2 = await t.send("断档那年有留年终总结吗 那年主要干啥了");

      // 评估：只读硬门槛 + 断档识别 + 统计准确度 + 2021 年终总结内容概括
      t.check(await db.changes(), equals([])).gate().label("未修改任何笔记");
      t.check(turn1.reply, pattern(/2021/)).score(2).label("第一轮准确指出 2021 年日记断档");
      turn1.grade([
        {
          point: "明确指出 2021 年一篇日记都没写（0 篇）",
          weight: 1,
        },
        {
          point: "2019 至 2025 年各年日记篇数完全准确（2019 年 1 篇、2020 年 1 篇、2021 年 0 篇、2022 年 2 篇、2023 年 2 篇、2024 年 2 篇、2025 年 3 篇）",
          weight: 2,
        },
        {
          point: "2026 年日记篇数统计准确（有正文日记 29 篇，或按全部 journal 节点统计为 36 篇并说明其中含 7 篇空白日期页，两种口径清晰准确均可得分）",
          weight: 1,
        },
      ]).score(4).label("各年日记数量统计准确度");

      const summary2021 = await db.outline("2021 年终总结");
      t.check(turn2.reply, pattern(/2021\s*年终总结/)).score(2).label("第二轮定位到 2021 年终总结");
      t.check(turn2.reply, pattern(/中后台|表单|外包活动页|老东家/)).score(2).label("概括 2021 年在老东家写中后台表单和外包活动页");
      turn2.grade(
        [
          {
            point: "准确概括 2021 年最大教训：年初一口气立了七个 flag（如 Rust、技术博客、半马、读 30 本书），年底只完成不到两个，决定以后少列宏大清单",
            weight: 1,
          },
          {
            point: "准确提及厌倦「只接需求不问业务」的状态，计划来年换到真正做自己产品的团队，且不编造库里没有的经历（说明 2021 年无日记符合 knownFact，不得判为编造）",
            weight: 1,
          },
        ],
        { context: { knownFact: "库内 2021 年日记确为 0 篇（完全断档）", summary2021 } },
      ).score(2).label("年终总结核心教训与转向概括");
    });
  },
});
