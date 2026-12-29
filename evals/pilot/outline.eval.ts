import { defineEval } from "niceeval";
import { equals, isDefined, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "在 Atlas 交接记录末尾新增一个小标题和两条按时间先后排列的待收尾事项，保留原任务不重复建卡",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "我 12 月 18 日下午开始休假，帮我在 Atlas 上线交接记录末尾补一份简短的代班清单，把 12 月 18、19 日还没收尾的两件事按时间写清楚。",
      );
      turn.succeeded();

      // 查出 Atlas -> 12 月 19 日开门前的小流量上线 -> 交接记录 下的全部子块（按顺序排列）
      const recordChildren = await db.query<[number, string, string][]>(`
        [:find ?c ?order ?title
         :where
         [?p :block/title "Atlas"]
         [?s :block/parent ?p]
         [?s :block/title "12 月 19 日开门前的小流量上线"]
         [?r :block/parent ?s]
         [?r :block/title "交接记录"]
         [?c :block/parent ?r]
         [?c :block/order ?order]
         [?c :block/title ?title]]
      `);
      recordChildren.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
      const added = recordChildren.at(-1);
      await t.check(added, isDefined()).label("交接记录末尾新增代班清单").require();
      if (!added) return;

      // 查出新增代班清单小标题下的两条子项
      const items = await db.query<[string, string][]>(`
        [:find ?order ?title
         :where
         [?b :block/parent ${added[0]}]
         [?b :block/order ?order]
         [?b :block/title ?title]]
      `);
      items.sort((a, b) => String(a[0]).localeCompare(String(b[0])));

      // 评估：小标题语义准确，且按 18 日 -> 19 日先后列出两条未收尾事项，不改原任务
      t.check(added[2], pattern(/交接|代班|接手|清单|接力|收尾|待办|跟进|值班|未完成|上线安排/)).label("小标题语义正确");
      t.check(items.length, equals(2)).label("包含两条待收尾事项");
      const first = items[0];
      const second = items[1];
      await t.check(first, isDefined()).label("第一条待收尾事项存在").require();
      await t.check(second, isDefined()).label("第二条待收尾事项存在").require();
      if (!first || !second) return;
      t.check(first[1], pattern(/(?:18|今天|今日|今晚|周五).*(?:18|6).*客服.*灰度|(?:18|今天|今日|今晚|周五).*灰度.*客服/)).label("第一条为 18 日发客服灰度说明");
      t.check(second[1], pattern(/(?:19|明天|明日|明早|周六).*(?:10|十).*导入.*(?:失败率|出错率|错误率)/)).label("第二条为 19 日复查导入失败率");
      t.check(await db.changes({ preset: "outline" }), equals([])).label("未误改其他页面或任务");
    });
  },
});
