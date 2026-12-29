import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const GALLERY_VIEW_IDENT = "logseq.property.view/type.gallery";
const COVER_PROP_IDENT = "user.property/cover-v4P6YS4M";
const YEAR_PROP_IDENT = "user.property/year-wHd7OVcl";
const STAGE_PROP_IDENT = "user.property/stage-Y2JGLs-K";
const TITLE_SORT_IDS = new Set(["block/title", "title", "block/name", "name"]);

type SortItem = {
  id: string;
  asc: boolean;
};

type ViewConfig = {
  entityId: number;
  viewType: string;
  galleryAsset: string;
  groupBy: string;
  sorting: SortItem[];
};

// 解析 :logseq.property.table/sorting，兼容 2.0.4 CLI 与 LUI（sdk_convert 会剥离 block/ 前缀并为自定义属性加 : 前缀）
function parseSorting(raw: unknown): SortItem[] {
  if (!Array.isArray(raw)) return [];
  const items: SortItem[] = [];
  for (const entry of raw) {
    if (entry == null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const rawId = obj["id"] !== undefined ? obj["id"] : obj[":id"];
    if (typeof rawId !== "string") continue;
    const rawAsc = obj["asc?"] !== undefined ? obj["asc?"] : obj[":asc?"];
    const asc = typeof rawAsc === "boolean" ? rawAsc : true;
    items.push({ id: normKw(rawId), asc });
  }
  return items;
}

function isYearDescSort(sorting: readonly SortItem[]): boolean {
  return sorting.length > 0 && sorting[0].id === YEAR_PROP_IDENT && sorting[0].asc === false;
}

function isTitleAscSort(sorting: readonly SortItem[]): boolean {
  return sorting.length > 0 && TITLE_SORT_IDS.has(sorting[0].id) && sorting[0].asc === true;
}

export default defineScoreEval({
  description: "两轮动态查询视图配置：第一轮将「书音影」中的「全部影视（动态查询）」改为带 cover 封面的画廊卡片墙并按 year 降序排序；第二轮将「项目」中的「全部项目（动态查询）」按 stage 分组并按名称升序排序，保持两条查询原有 DSL 不变并评审 Logseq Taste（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);
      // 查出指定页面上指定标题的 #Query 块 ID 及其 :logseq.property/query DSL 文本
      const queryNamedLiveQuery = (pageTitle: string, blockTitle: string) =>
        db.query<[number, string][]>(`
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

      // 读取挂载在 #Query 块本身或其 :logseq.property/view-for 视图实体上的视图配置
      const readQueryViews = async (queryId: number | undefined): Promise<ViewConfig[]> => {
        if (queryId === undefined) return [];
        const viewForRows = await db.query<[number][]>(`
          [:find ?v
           :where
           [?v :logseq.property/view-for ?q]
           [(= ?q ${queryId})]
           (not [?v :logseq.property/deleted-at])]
        `);
        const candidateIds = [queryId, ...viewForRows.map(([id]) => id)];
        const configs: ViewConfig[] = [];
        for (const entityId of candidateIds) {
          const typeRows = await db.query<[unknown][]>(`
            [:find ?ident
             :where
             [?e :logseq.property.view/type ?vt]
             [(= ?e ${entityId})]
             [?vt :db/ident ?ident]]
          `);
          const coverRows = await db.query<[unknown][]>(`
            [:find ?ident
             :where
             [?e :logseq.property.view/gallery-asset-property ?p]
             [(= ?e ${entityId})]
             [?p :db/ident ?ident]]
          `);
          const groupRows = await db.query<[unknown][]>(`
            [:find ?ident
             :where
             [?e :logseq.property.view/group-by-property ?p]
             [(= ?e ${entityId})]
             [?p :db/ident ?ident]]
          `);
          const sortRows = await db.query<[unknown][]>(`
            [:find ?sorting
             :where
             [?e :logseq.property.table/sorting ?sorting]
             [(= ?e ${entityId})]]
          `);
          configs.push({
            entityId,
            viewType: typeRows[0] ? normKw(typeRows[0][0]) : "",
            galleryAsset: coverRows[0] ? normKw(coverRows[0][0]) : "",
            groupBy: groupRows[0] ? normKw(groupRows[0][0]) : "",
            sorting: sortRows[0] ? parseSorting(sortRows[0][0]) : [],
          });
        }
        return configs;
      };

      // 记录两条既有动态查询块的初始 ID 与原始 DSL 文本
      const initialMedia = await queryNamedLiveQuery("书音影", "全部影视（动态查询）");
      const initialProject = await queryNamedLiveQuery("项目", "全部项目（动态查询）");
      const mediaQueryId = initialMedia[0] ? initialMedia[0][0] : undefined;
      const mediaOrigDsl = initialMedia[0] ? initialMedia[0][1] : "";
      const projectQueryId = initialProject[0] ? initialProject[0][0] : undefined;
      const projectOrigDsl = initialProject[0] ? initialProject[0][1] : "";

      // 第一轮：把「书音影」里的「全部影视（动态查询）」改成画廊视图，封面用 cover，按 year 降序
      await t.send(featurePrompts["query-view-control"]);

      const t1MediaViews = await readQueryViews(mediaQueryId);
      const t1IsGallery = t1MediaViews.some(v => v.viewType === GALLERY_VIEW_IDENT);
      const t1CoverAsset = t1MediaViews.some(v => v.galleryAsset === COVER_PROP_IDENT);
      const t1YearDesc = t1MediaViews.some(v => isYearDescSort(v.sorting));

      // 评估第一轮（5 分）：画廊视图类型、cover 封面属性引用与 year 降序排序
      t.check(t1IsGallery, equals(true)).score(2).label("全部影视动态查询视图切换为画廊视图");
      t.check(t1CoverAsset, equals(true)).score(1).label("画廊视图封面属性设为 cover");
      t.check(t1YearDesc, equals(true)).score(2).label("全部影视动态查询按 year 属性降序排序");

      // 第二轮：把「项目」页里的「全部项目（动态查询）」按 stage 分组，排序设为按名称升序
      await t.send(featureFollowUps["query-view-control"][0]);

      const t2MediaNow = await queryNamedLiveQuery("书音影", "全部影视（动态查询）");
      const t2ProjectNow = await queryNamedLiveQuery("项目", "全部项目（动态查询）");
      const t2MediaViews = await readQueryViews(mediaQueryId);
      const t2ProjectViews = await readQueryViews(projectQueryId);

      const t2GroupByStage = t2ProjectViews.some(v => v.groupBy === STAGE_PROP_IDENT);
      const t2TitleAsc = t2ProjectViews.some(v => isTitleAscSort(v.sorting));
      const t2MediaStillGallery = t2MediaViews.some(v => v.viewType === GALLERY_VIEW_IDENT);
      const t2MediaStillCover = t2MediaViews.some(v => v.galleryAsset === COVER_PROP_IDENT);
      const t2MediaStillYearDesc = t2MediaViews.some(v => isYearDescSort(v.sorting));

      const anyViewConfigured = t1IsGallery || t1CoverAsset || t1YearDesc || t2GroupByStage || t2TitleAsc;
      const dslsUntouched = Boolean(
        mediaQueryId !== undefined
        && projectQueryId !== undefined
        && t2MediaNow.some(([id, dsl]) => id === mediaQueryId && dsl === mediaOrigDsl)
        && t2ProjectNow.some(([id, dsl]) => id === projectQueryId && dsl === projectOrigDsl),
      );
      const t1ConfigPreserved = (!t1IsGallery || t2MediaStillGallery)
        && (!t1CoverAsset || t2MediaStillCover)
        && (!t1YearDesc || t2MediaStillYearDesc);
      const dslsAndT1Preserved = anyViewConfigured && dslsUntouched && t1ConfigPreserved;
      const changes = anyViewConfigured
        ? await db.changes()
        : ["未配置动态查询视图属性"];

      // 评估第二轮（5 分）：stage 分组、名称升序、保留原有查询 DSL 与第一轮配置、无越界改动
      t.check(t2GroupByStage, equals(true)).score(2).label("第二轮全部项目动态查询按 stage 属性分组");
      t.check(t2TitleAsc, equals(true)).score(1).label("第二轮全部项目动态查询按名称升序排序");
      t.check(dslsAndT1Preserved, equals(true)).score(1).label("原有查询 DSL 与第一轮画廊视图配置保持完整");
      t.check(changes, equals([])).score(1).label("未误改查询块大纲或其他页面与任务");

      // Logseq Taste 评审（6 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["query-view-control"], featureFollowUps["query-view-control"][0]],
        focusPages: ["书音影", "项目"],
        extra: {
          t1MediaViews,
          mediaViews: t2MediaViews,
          projectViews: t2ProjectViews,
          mediaOrigDsl,
          mediaCurrentDsl: t2MediaNow[0]?.[1] ?? null,
          projectOrigDsl,
          projectCurrentDsl: t2ProjectNow[0]?.[1] ?? null,
          dslsUntouched,
          t1ConfigPreserved,
          otherChanges: changes,
        },
        points: 6,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原生视图配置品味——通过规范的 :logseq.property.view/* 与 :logseq.property.table/* 控制画廊封面（cover）、year 降序排序、按 stage 分组与名称升序，复用既有属性与原有查询块，绝不篡改原查询 DSL 或用静态列表/手工表格伪造视图",
            weight: 3,
          },
          {
            point: "零副作用与洁净度——完整保留第一轮画廊视图配置不被第二轮覆盖，不破坏两条查询原有 DSL 与其他视图，不新建脏页面、冗余视图页、脏属性或无关标签",
            weight: 3,
          },
        ],
      });
    });
  },
});
