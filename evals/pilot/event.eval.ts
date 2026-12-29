import { defineScoreEval } from "niceeval";
import { equals, isDefined, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮日记事件与嵌套子块写入：第一轮在 2026-12-18 日记末尾追加带 #事件 与 [[Atlas]] 双链的 16:00 事件；第二轮在该块下新增带 [[林玫]] 双链的嵌套子块（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：在 2026-12-18 日记末尾追加 16:00 事件块
      await t.send(
        "帮我在 12 月 18 日的日记里补一条 16:00 的事件：出发前检查了值班机和耳机，确认 Atlas 上线交接已全部就绪。",
      );

      // 查出 2026-12-18 日记下的顶级块，定位新增的 16:00 事件块
      const blocks = await db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?p :block/journal-day 20261218]
         [?b :block/parent ?p]
         [?b :block/title ?title]]
      `);
      const added = blocks.find(([, title]) => /16:00/.test(title));
      const tags = added
        ? await db.query<[string][]>(`[:find ?t :where [${added[0]} :block/tags ?tg] [?tg :block/title ?t]]`)
        : [];
      const refs = added
        ? await db.query<[string][]>(`[:find ?r :where [${added[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];

      // 评估第一轮：新增块、正文完整、真实 #事件 标签与 [[Atlas]] 双链
      t.check(added, isDefined()).score(2).label("新增 16:00 事件块");
      t.check(
        added ? added[1] : "",
        pattern(/16:00.*(?:值班机.*耳机|耳机.*值班机).*(?:交接|就绪)/),
      ).score(1).label("完整保留 16:00 事件正文");
      t.check(tags.map(([tag]) => tag), some(equals("事件"))).score(3).label("关联事件标签");
      t.check(refs.map(([ref]) => ref), some(equals("Atlas"))).score(2).label("双链引用 Atlas");

      // 第二轮：在刚才新建的 16:00 事件块下挂一条嵌套子块并双链 [[林玫]]
      await t.send(
        "顺手在这条 16:00 事件下面补一条子块：明天去前台领门卡，直接去 B07 找林玫。记得双链关联林玫。",
      );

      // 查出 16:00 事件块下的直接子块及其真实 [[双链]] 引用
      const children = added
        ? await db.query<[number, string][]>(`[:find ?c ?title :where [?c :block/parent ${added[0]}] [?c :block/title ?title]]`)
        : [];
      const child = children[0];
      const childRefs = child
        ? await db.query<[string][]>(`[:find ?r :where [${child[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];
      const changes = added
        ? await db.changes({ append: { page: "2026-12-18", blockId: added[0] } })
        : ["未在 2026-12-18 日记新增 16:00 事件块"];

      // 评估第二轮：嵌套子块挂在 16:00 块下、保留门卡与 B07 内容、真实双链 [[林玫]] 且无其他误改
      t.check(child, isDefined()).score(2).label("在 16:00 事件下新增嵌套子块");
      t.check(child ? child[1] : "", pattern(/门卡.*B07|B07.*门卡/i)).score(1).label("子块保留门卡与 B07 信息");
      t.check(childRefs.map(([ref]) => ref), some(equals("林玫"))).score(2).label("子块双链引用林玫");
      t.check(changes, equals([])).score(1).label("仅在当天日记末尾追加事件并保留原有内容");
    });
  },
});
