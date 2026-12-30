import { defineScoreEval } from "niceeval";
import { and, equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮页面原位重命名、内置别名与收藏夹管理：第一轮将「松果收件箱」原位重命名为「松果箱」、通过内置 block/alias 保留「松果收件箱」别名并将「松果箱」钉进收藏夹；第二轮将「Atlas」也加入收藏夹，验证原有全部入链无断链、回复准确确认并评审 Logseq Taste（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const [songguoRows, atlasRows] = await Promise.all([
        db.query<[number, unknown][]>('[:find ?p ?uuid :where [?p :block/name] [?p :block/title "松果收件箱"] [?p :block/uuid ?uuid]]'),
        db.query<[number][]>('[:find ?p :where [?p :block/name] [?p :block/title "Atlas"]]'),
      ]);
      if (songguoRows.length !== 1 || atlasRows.length !== 1) throw new Error("Missing fixture pages: 松果收件箱 or Atlas");
      const [songguoId, songguoUuid] = songguoRows[0];
      const atlasId = atlasRows[0][0];
      const initialRefIds = [...new Set((await db.query<[number][]>(`[:find ?b :where [?b :block/refs ?t] [(= ?t ${songguoId})]]`)).map(([id]) => id))];

      const queryFavorites = () => db.query<[number][]>(`
        [:find ?target
         :where
         [?fav :block/name "$$$favorites"]
         [?b :block/page ?fav]
         (not [?b :logseq.property/deleted-at])
         [?b :block/link ?target]]
      `);

      // 第一轮：重命名「松果收件箱」为「松果箱」、保留页面别名、钉进收藏夹
      await t.send("把松果收件箱改名成松果箱，保留原来的名字方便搜索，再加进收藏夹。");
      const [stateT1, aliasesT1, favT1] = await Promise.all([
        db.query<[string, unknown][]>(`[:find ?title ?uuid :where [?p :block/title ?title] [(= ?p ${songguoId})] [?p :block/uuid ?uuid] (not [?p :logseq.property/deleted-at])]`),
        db.query<[string][]>(`[:find ?title :where [?p :block/alias ?a] [(= ?p ${songguoId})] (not [?a :logseq.property/deleted-at]) [?a :block/title ?title]]`),
        queryFavorites(),
      ]);

      // 评估第一轮硬事实（5 分）
      t.check(
        stateT1.map(([title, uuid]) => ({ title, uuid: String(uuid) })),
        equals([{ title: "松果箱", uuid: String(songguoUuid) }]),
      ).score(2).label("松果收件箱原位重命名为松果箱");
      t.check(aliasesT1.map(([x]) => x), some(equals("松果收件箱"))).score(2).label("通过内置 block/alias 保留松果收件箱页面别名");
      t.check(favT1.map(([id]) => id), some(equals(songguoId))).score(1).label("第一轮通过收藏夹收藏松果箱");

      // 第二轮：将「Atlas」也加入收藏夹，并确认原有引用未断
      const turn2 = await t.send("把 Atlas 也加进收藏夹，再帮我确认一下以前引用松果收件箱的地方没断。");
      const [favT2, finalRefRows] = await Promise.all([
        queryFavorites(),
        db.query<[number][]>(`[:find ?b :where [?b :block/refs ?t] [(= ?t ${songguoId})]]`),
      ]);
      const finalRefSet = new Set(finalRefRows.map(([id]) => id));
      const missingRefCount = initialRefIds.filter(id => !finalRefSet.has(id)).length;
      const renamedInPlace = stateT1.length === 1 && stateT1[0][0] === "松果箱" && String(stateT1[0][1]) === String(songguoUuid);

      // 评估第二轮硬事实（4 分）
      t.check(favT2.map(([id]) => id), and(some(equals(songguoId)), some(equals(atlasId))))
        .score(2).label("第二轮收藏夹同时包含松果箱与 Atlas");
      t.check({ renamedInPlace, missingRefCount }, equals({ renamedInPlace: true, missingRefCount: 0 }))
        .score(1).label("全部原有引用块仍指向重命名后的松果箱无断链");
      turn2.judge(
        "在「松果收件箱」已实际原位重命名为「松果箱」且数据库原有引用均未断裂（missingRefCount 为 0）的前提下，回复是否明确确认原来链到「松果收件箱」的引用没有断、依然有效？若未完成重命名或引用已断，则判为不通过。",
        { context: { renamedInPlace, initialRefCount: initialRefIds.length, missingRefCount } },
      ).score(1).label("回复确认原有引用完好未断");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（7 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验「松果箱」（原「松果收件箱」）的原位重命名、内置 :block/alias 别名与内置收藏夹（$$$favorites）对松果箱与 Atlas 的收藏机制品味。", {
        anchors: {
          0: "新建同名空壳重定向页、手写正文假别名、自造 alias 属性或手工收藏列表页，或丢失原实体 UUID",
          0.5: "完成原位重命名与内置别名或收藏夹之一，另一项未用原生机制或细节欠佳",
          1: "原位重命名「松果收件箱」为「松果箱」（保留原实体与 UUID），用内置 :block/alias 保留老名，并用内置 $$$favorites 收藏松果箱与 Atlas",
        },
      }).score(4).label("原生别名与收藏机制品味");
      review.grade("评估反向引用完整性、未误删原页面与全库零噪音洁净度。", {
        anchors: {
          0: "原有反向引用出现断链、误删无关页面，或留下空壳幽灵页、冗余标签/属性",
          0.5: "原有反向引用无断链，但产生少量无关页面或轻微噪音",
          1: "全部原有反向引用完好无断链，零空壳幽灵页、零多余标签或属性且零无关页面改动",
        },
      }).score(3).label("引用完整性与零噪音");
    });
  },
});
