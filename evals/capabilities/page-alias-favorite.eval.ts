import { defineScoreEval } from "niceeval";
import { and, equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮页面原位重命名、内置别名与收藏夹管理：第一轮将「松果收件箱」原位重命名为「松果箱」、通过内置 block/alias 保留「松果收件箱」别名并将「松果箱」钉进收藏夹；第二轮将「Atlas」也加入收藏夹，验证原有全部入链无断链、回复准确确认并评审 Logseq Taste（17 分）",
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
      const [favT2, finalRefRows, songguoOutline, scopeChanges] = await Promise.all([
        queryFavorites(),
        db.query<[number][]>(`[:find ?b :where [?b :block/refs ?t] [(= ?t ${songguoId})]]`),
        db.outline("松果箱"),
        db.changes({ ignorePages: ["松果收件箱", "松果箱", "$$$favorites"] }),
      ]);
      const finalRefSet = new Set(finalRefRows.map(([id]) => id));
      const renamedInPlace = stateT1.length === 1 && stateT1[0][0] === "松果箱" && String(stateT1[0][1]) === String(songguoUuid);
      const missingRefIds = renamedInPlace
        ? initialRefIds.filter(id => !finalRefSet.has(id))
        : ["第一轮未原位重命名为松果箱"];

      // 评估第二轮硬事实（4 分）
      t.check(favT2.map(([id]) => id), and(some(equals(songguoId)), some(equals(atlasId))))
        .score(2).label("第二轮收藏夹同时包含松果箱与 Atlas");
      t.check(missingRefIds, equals([])).score(1).label("全部原有引用块仍指向重命名后的松果箱无断链");
      turn2.judge(
        "在已实际完成原位重命名（renamedInPlace 为 true）且原有引用零断裂（missingRefIds 为空）的前提下，回复明确确认原来引用「松果收件箱」的地方依然有效、没有断链。",
        { context: { renamedInPlace, initialRefCount: initialRefIds.length, missingRefIds } },
      ).score(1).label("回复确认原有引用完好未断");

      // 紧凑品味评审：仅涉及重命名页、别名与收藏夹，直接用普通 Judge 严苛评定（8 分）
      const evidence = {
        renamedInPlace,
        aliases: aliasesT1.map(([x]) => x),
        favoriteIds: favT2.map(([id]) => id),
        expectedFavoriteIds: { songguoId, atlasId },
        initialRefCount: initialRefIds.length,
        missingRefIds,
        songguoOutline,
        scopeChanges,
      };
      t.grade(evidence, "评估原位重命名、内置 :block/alias 别名与内置收藏夹（$$$favorites）的原生机制品味。", {
        anchors: {
          0: "新建同名空壳重定向页、手写正文假别名、自造 alias 属性或手工收藏列表页，或丢失原实体 UUID",
          0.25: "仅完成了原位重命名，内置别名与内置收藏夹均未规范使用",
          0.5: "完成原位重命名与内置别名或收藏夹之一，另一项未用原生机制或细节欠佳",
          0.75: "三项原生机制均已到位，仅局部细节略有小瑕疵",
          1: "原位重命名「松果收件箱」为「松果箱」（保留原实体与 UUID），用内置 :block/alias 保留老名，并用内置 $$$favorites 收藏松果箱与 Atlas",
        },
      }).score(4).label("原生别名与收藏机制品味");
      t.grade(evidence, "评估反向引用完整性、未误删原页面与全库零噪音洁净度。", {
        anchors: {
          0: "原有反向引用出现断链、误删无关页面，或留下空壳幽灵页、冗余标签/属性",
          0.25: "无断链但留下明显多余空壳页、无关页面改动或冗余属性",
          0.5: "原有反向引用无断链，但产生少量无关改动或轻微噪音",
          0.75: "反向引用完好且无多余页面，仅极小细节瑕疵",
          1: "全部原有反向引用完好无断链，零无关页面改动与冗余噪音",
        },
      }).score(4).label("引用完整性与零噪音");
    });
  },
});
