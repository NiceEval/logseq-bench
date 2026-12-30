import { defineScoreEval } from "niceeval";
import { equals, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");
const TITLE_SORT_IDS = new Set(["block/title", "title", "block/name", "name"]);

function parseSorting(raw: unknown): { id: string; asc: boolean }[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const obj = entry as Record<string, unknown>;
    const rawId = obj["id"] ?? obj[":id"];
    if (typeof rawId !== "string") return [];
    const rawAsc = obj["asc?"] ?? obj[":asc?"];
    return [{ id: normKw(rawId), asc: typeof rawAsc === "boolean" ? rawAsc : true }];
  });
}

export default defineScoreEval({
  description: "两轮动态查询视图配置：第一轮将「书音影」中的「全部影视（动态查询）」改为带 cover 封面的画廊卡片墙并按 year 降序排序；第二轮将「项目」中的「全部项目（动态查询）」按 stage 分组并按名称升序排序，保持两条查询原有 DSL 不变并评审 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryLiveQuery = (pageTitle: string, blockTitle: string) => db.query<[number, string][]>(`
        [:find ?b ?qText
         :where
         [?p :block/title ${JSON.stringify(pageTitle)}]
         [?b :block/page ?p]
         [?b :block/tags :logseq.class/Query]
         (not [?b :logseq.property/deleted-at])
         [?b :block/title ${JSON.stringify(blockTitle)}]
         [?b :logseq.property/query ?qb]
         [?qb :block/title ?qText]]
      `);
      const readViews = async (queryId: number) => {
        const viewIds = (await db.query<[number][]>(
          `[:find ?v :where [?v :logseq.property/view-for ?q] [(= ?q ${queryId})] (not [?v :logseq.property/deleted-at])]`,
        )).map(([id]) => id);
        return Promise.all([queryId, ...viewIds].map(async id => {
          const [typeRows, coverRows, groupRows, sortRows] = await Promise.all([
            db.query<[unknown][]>(`[:find ?k :where [?e :logseq.property.view/type ?vt] [(= ?e ${id})] [?vt :db/ident ?k]]`),
            db.query<[string][]>(`[:find ?t :where [?e :logseq.property.view/gallery-asset-property ?p] [(= ?e ${id})] [?p :block/title ?t]]`),
            db.query<[string][]>(`[:find ?t :where [?e :logseq.property.view/group-by-property ?p] [(= ?e ${id})] [?p :block/title ?t]]`),
            db.query<[unknown][]>(`[:find ?s :where [?e :logseq.property.table/sorting ?s] [(= ?e ${id})]]`),
          ]);
          return {
            viewType: typeRows[0] ? normKw(typeRows[0][0]) : "",
            galleryAsset: coverRows.length > 0 ? coverRows[0][0] : "",
            groupBy: groupRows.length > 0 ? groupRows[0][0] : "",
            sorting: sortRows[0] ? parseSorting(sortRows[0][0]) : [],
          };
        }));
      };

      const [[mediaInit], [projectInit], yearPropRows, mediaOutlineBefore, projectOutlineBefore] = await Promise.all([
        queryLiveQuery("书音影", "全部影视（动态查询）"),
        queryLiveQuery("项目", "全部项目（动态查询）"),
        db.query<[unknown][]>('[:find ?k :where [?p :block/tags :logseq.class/Property] (not [?p :logseq.property/deleted-at]) [?p :block/title "year"] [?p :db/ident ?k]]'),
        db.outline("书音影"),
        db.outline("项目"),
      ]);
      if (!mediaInit || !projectInit || yearPropRows.length !== 1) throw new Error("Missing fixture queries or year prop");
      const [mediaQueryId, mediaOrigDsl] = mediaInit;
      const [projectQueryId, projectOrigDsl] = projectInit;
      const yearIdent = normKw(yearPropRows[0][0]);

      // 第一轮：把「书音影」里的「全部影视（动态查询）」改成画廊视图，封面用 cover，按 year 降序
      await t.send("把书音影里的影视列表改成带封面的画廊视图，按年份从新到旧排。");
      const t1MediaViews = await readViews(mediaQueryId);

      // 评估第一轮硬事实（5 分）
      t.check(t1MediaViews.map(v => v.viewType), some(equals("logseq.property.view/type.gallery")))
        .score(2).label("全部影视动态查询视图切换为画廊视图");
      t.check(t1MediaViews.map(v => v.galleryAsset), some(equals("cover")))
        .score(1).label("画廊视图封面属性设为 cover");
      t.check(
        t1MediaViews.map(v => (v.sorting.length > 0 ? v.sorting[0] : null)),
        some(equals({ id: yearIdent, asc: false })),
      ).score(2).label("全部影视动态查询按 year 属性降序排序");

      // 第二轮：把「项目」页里的「全部项目（动态查询）」按 stage 分组，排序设为按名称升序
      await t.send("项目页的全部项目列表按阶段分组，组内按名称排序。");
      const [[mediaAfter], [projectAfter], t2MediaViews, t2ProjectViews, mediaOutlineAfter, projectOutlineAfter] = await Promise.all([
        queryLiveQuery("书音影", "全部影视（动态查询）"),
        queryLiveQuery("项目", "全部项目（动态查询）"),
        readViews(mediaQueryId),
        readViews(projectQueryId),
        db.outline("书音影"),
        db.outline("项目"),
      ]);
      const anyConfigured = t1MediaViews.some(v => v.viewType || v.galleryAsset || v.sorting.length > 0)
        || t2ProjectViews.some(v => v.groupBy || v.sorting.length > 0);
      const mediaDslAfter = mediaAfter ? mediaAfter[1] : null;
      const projectDslAfter = projectAfter ? projectAfter[1] : null;
      const changes = anyConfigured
        ? await db.changes({ ignorePages: ["书音影", "项目"] })
        : ["未配置动态查询视图属性"];

      // 评估第二轮硬事实（5 分）
      t.check(t2ProjectViews.map(v => v.groupBy), some(equals("stage")))
        .score(2).label("第二轮全部项目动态查询按 stage 属性分组");
      t.check(
        t2ProjectViews.map(v => (
          v.sorting.length > 0
            ? { id: TITLE_SORT_IDS.has(v.sorting[0].id) ? "title" : v.sorting[0].id, asc: v.sorting[0].asc }
            : null
        )),
        some(equals({ id: "title", asc: true })),
      ).score(1).label("第二轮全部项目动态查询按名称升序排序");
      t.check([mediaDslAfter, projectDslAfter], equals([mediaOrigDsl, projectOrigDsl]))
        .score(0.5).label("两条动态查询原有 DSL 保持完整未篡改");
      t.check(t2MediaViews.map(v => v.viewType), some(equals("logseq.property.view/type.gallery")))
        .score(0.25).label("第二轮保留全部影视画廊视图类型");
      t.check(
        t2MediaViews.map(v => (v.sorting.length > 0 ? v.sorting[0] : null)),
        some(equals({ id: yearIdent, asc: false })),
      ).score(0.25).label("第二轮保留全部影视按 year 降序排序");
      t.check(
        { media: mediaOutlineAfter, project: projectOutlineAfter },
        equals({ media: mediaOutlineBefore, project: projectOutlineBefore }),
      ).score(0.5).label("书音影与项目页原有大纲结构未被改动");
      t.check(changes, equals([])).score(0.5).label("未误改其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（8 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验「书音影」中的「全部影视（动态查询）」与「项目」中的「全部项目（动态查询）」及其 :logseq.property/view-for 视图配置，评估画廊封面、year 降序、stage 分组与名称升序的原生属性品味。", {
        anchors: {
          0: "篡改原查询 DSL、用静态列表/手工表格伪造视图，或未用规范 :logseq.property.view/* 与 :logseq.property.table/*",
          0.25: "仅完成了部分视图配置且缺失多项要求或配置有明显瑕疵",
          0.5: "配置了大部分原生视图属性且未篡改 DSL，但遗漏封面/排序/分组其中一项",
          0.75: "两轮视图四项核心配置均已落地且未篡改 DSL，仅次要属性细节略有瑕疵",
          1: "严格通过 :logseq.property.view/* 与 :logseq.property.table/* 复用既有 cover/year/stage 属性完成全部两轮视图配置，绝不改动原查询 DSL",
        },
      }).score(4).label("原生视图配置品味");
      review.grade("实地查验两轮叠加零副作用与全库洁净度。", {
        anchors: {
          0: "第二轮覆盖了第一轮画廊视图配置、破坏原查询块大纲，或新建脏页面/冗余视图页/无关属性标签",
          0.25: "两轮配置存在明显互相干扰或留下多余脏实体/空壳页",
          0.5: "两轮视图配置均保留，但页面大纲或附加实体存在轻微噪音",
          0.75: "两轮配置完整保留且无多余实体，仅极细微洁净度瑕疵",
          1: "完整保留第一轮画廊视图配置不被第二轮覆盖，两条查询原有 DSL 与大纲完好，零脏页面、冗余视图页或多余属性标签",
        },
      }).score(4).label("零副作用与洁净度");
    });
  },
});
