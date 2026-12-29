import { defineEval } from "niceeval";
import { equals, isDefined, matches } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "在 Atlas 交接记录末尾新增一个小标题和两条按时间先后排列的待收尾事项，保留原任务不重复建卡",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "我 12 月 18 日下午开始休假，帮我在 Atlas 上线交接记录末尾补一份简短的代班清单，把 12 月 18、19 日还没收尾的两件事按时间写清楚。",
      );
      turn.succeeded();

      const record = await db.block("Atlas", "12 月 19 日开门前的小流量上线", "交接记录");
      await t.check(record, isDefined()).label("交接记录存在").require();
      if (!record) return;

      const added = record.children.at(-1);
      await t.check(added, isDefined()).label("交接记录末尾新增代班清单").require();
      if (!added) return;

      t.check(added.title, matches(/交接|代班|接手|清单|接力|收尾|待办|跟进|值班|未完成|上线安排/)).label("小标题语义正确");
      t.check(added.children.length, equals(2)).label("包含两条待收尾事项");
      t.check(added.children[0]?.title ?? "", matches(/(?:18|今天|今日|今晚|周五).*(?:18|6).*客服.*灰度|(?:18|今天|今日|今晚|周五).*灰度.*客服/)).label("第一条为 18 日发客服灰度说明");
      t.check(added.children[1]?.title ?? "", matches(/(?:19|明天|明日|明早|周六).*(?:10|十).*导入.*(?:失败率|出错率|错误率)/)).label("第二条为 19 日复查导入失败率");
      t.check(await db.changes({ preset: "outline" }), equals([])).label("未误改其他页面或任务");
    });
  },
});
