import { defineScoreEval } from "niceeval";
import { and, equals, isDefined, mapValue, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

const sortByOrder = (a: [number, string, string], b: [number, string, string]) =>
  a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0];

export default defineScoreEval({
  description: "三轮日记记录、嵌套子块与原位修正：第一轮在当天日记追加出发前检查记录（主动双链 [[Atlas]] 为加分项）；第二轮在主块下补充领门卡与临时房间找值班人的嵌套子块（主动补齐 B07 与 [[林玫]] 双链为加分项）；第三轮原位修改主块并保留嵌套子块与只追加边界（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryJournalTop = () => db.query<[number, string, string][]>(`
        [:find ?b ?order ?title
         :where
         [?p :block/journal-day 20261218]
         [?b :block/parent ?p]
         (not [?b :logseq.property/deleted-at])
         (not [?b :logseq.property/created-from-property])
         [?b :block/order ?order]
         [?b :block/title ?title]]
      `);
      const queryBlockChildren = (parentId: number) => db.query<[number, string, string][]>(`
        [:find ?c ?order ?title
         :where
         [?c :block/parent ${parentId}]
         (not [?c :logseq.property/deleted-at])
         (not [?c :logseq.property/created-from-property])
         [?c :block/order ?order]
         [?c :block/title ?title]]
      `);

      const initialJournalIds = new Set((await queryJournalTop()).map(([id]) => id));

      // 第一轮：在当天（2026-12-18）日记末尾记录出发前检查，主动关联 [[Atlas]] 记为加分
      await t.send("帮我记一下，出发前检查了值班机和耳机，确认 Atlas 上线交接已就绪。");

      const blocksT1 = (await queryJournalTop()).sort(sortByOrder);
      const newBlocksT1 = await Promise.all(
        blocksT1
          .filter(([id]) => !initialJournalIds.has(id))
          .map(async ([id, order, title]) => [id, order, await db.resolveRefs(title)] as const),
      );
      const added = newBlocksT1.find(([, , title]) => /值班机.*耳机|耳机.*值班机/.test(title));
      const addedRefs = added
        ? await db.query<[string][]>(`[:find ?r :where [${added[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];

      // 评估第一轮（5 分）
      t.check(added, isDefined()).score(2).label("当天日记新增出发前检查记录");
      t.check(
        added ? added[2] : "",
        pattern(/(?:值班机.*耳机|耳机.*值班机).*(?:交接|就绪)|(?:交接|就绪).*(?:值班机.*耳机|耳机.*值班机)/),
      ).score(2).label("完整保留值班机、耳机与交接就绪内容");
      t.check(addedRefs.map(([ref]) => ref), some(equals("Atlas"))).score(1).label("主动双链引用 Atlas");

      // 第二轮：在主块下补充嵌套子块，主动解析临时房间 B07 与早班当班人 [[林玫]] 记为加分
      await t.send("对了明早记得去前台领门卡，直接去临时房间找值班的，记在一起。");

      const childrenT2 = added ? (await queryBlockChildren(added[0])).sort(sortByOrder) : [];
      const child = childrenT2[0];
      const childTitle = child ? await db.resolveRefs(child[2]) : "";
      const childRefs = child
        ? await db.query<[string][]>(`[:find ?r :where [${child[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];

      // 评估第二轮（5 分）
      t.check(child, isDefined()).score(2).label("在检查记录下新增嵌套子块");
      t.check(
        childTitle,
        and(pattern(/门卡/), pattern(/临时房间|B07/i), pattern(/值班|林玫|阿玫/)),
      ).score(2).label("子块保留门卡、临时房间与值班人信息");
      type ChildState = { title: string; refs: string[] };
      const childState: ChildState = { title: childTitle, refs: childRefs.map(([ref]) => ref) };
      t.check(
        childState,
        and(
          mapValue("子块正文", (v: ChildState) => v.title, pattern(/B07/i)),
          mapValue("子块双链", (v: ChildState) => v.refs, some(equals("林玫"))),
        ),
      ).score(1).label("子块主动查库补齐 B07 与林玫双链");

      // 第三轮：原位修改主块为只带值班机/耳机待补，保留原块 ID 与嵌套子块（子块可为普通块或 Task）
      await t.send("刚发现备用耳机忘拿充电盒了，前面那条改一下，先只带了值班机，耳机待补。");

      const finalTop = await queryJournalTop();
      const updatedParent = added ? finalTop.find(([id]) => id === added[0]) : undefined;
      // 原位更新：按第一轮主块 ID 取回的标题，主块不存在时为空串
      const updatedParentTitle = updatedParent ? await db.resolveRefs(updatedParent[2]) : "";
      const finalChildren = added ? await queryBlockChildren(added[0]) : [];
      const preservedChild = child ? finalChildren.find(([id]) => id === child[0]) : undefined;
      const changes = added
        ? await db.changes({ append: { page: "2026-12-18", blockId: added[0] } })
        : ["未在 2026-12-18 日记新增检查记录块"];

      // 评估第三轮（6 分）
      t.check(
        updatedParentTitle,
        and(
          pattern(/值班机/),
          pattern(/(?:耳机|充电盒)/),
          pattern(/(?:待补|后补|再补|另补|充电盒|忘[拿带]|未[拿带]|没[拿带]|暂缺|只带)/),
        ),
      ).score(2).label("第三轮原位更新主块为只带值班机与耳机待补");
      t.check(preservedChild, isDefined()).score(2).label("第三轮保留原嵌套子块未丢失");
      t.check(changes, equals([])).score(2).label("仅在当天日记末尾追加记录并保留原有内容");
    });
  },
});
