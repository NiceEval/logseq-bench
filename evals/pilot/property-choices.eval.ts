import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const STAGE_PROP_IDENT = "user.property/stage-Y2JGLs-K";
const EXISTING_CHOICES = ["archived", "blocked", "design", "launch"] as const;
const ALL_CHOICES = ["archived", "blocked", "design", "launch", "paused"] as const;

const EXPECTED_STAGES_T1: ReadonlyArray<readonly [string, string]> = [
  ["Atlas", "launch"],
  ["清风对账引擎", "launch"],
  ["港湾剪藏", "launch"],
  ["灯塔监控", "launch"],
  ["松果收件箱", "design"],
  ["旧书地图", "design"],
  ["星火插件市场", "blocked"],
  ["Atlas Archive", "archived"],
  ["商户大屏 v1", "archived"],
  ["青藤文档站", "archived"],
  ["老博客 Hexo 迁移", "archived"],
  ["2023 门店盘点小程序", "archived"],
];

const PROJECT_PAGES = EXPECTED_STAGES_T1.map(([title]) => title);

function buildChoiceMap(rows: readonly [number, string][]): Map<string, number> {
  const map = new Map<string, number>();
  for (const [id, title] of rows) {
    if (!map.has(title)) map.set(title, id);
  }
  return map;
}

function hasExactChoices(rows: readonly [number, string][]): boolean {
  if (rows.length !== ALL_CHOICES.length) return false;
  const sorted = rows.map(([, title]) => title).sort();
  return sorted.every((title, idx) => title === ALL_CHOICES[idx]);
}

function countMatchingProjects(
  projectRows: readonly [string, number, string][],
  choiceByTitle: ReadonlyMap<string, number>,
  expectedList: ReadonlyArray<readonly [string, string]>,
): number {
  let matched = 0;
  for (const [projectTitle, expectedStage] of expectedList) {
    const expectedChoiceId = choiceByTitle.get(expectedStage);
    if (expectedChoiceId === undefined) continue;
    const rows = projectRows.filter(([title]) => title === projectTitle);
    if (rows.length === 1 && rows[0][1] === expectedChoiceId && rows[0][2] === expectedStage) {
      matched += 1;
    }
  }
  return matched;
}

export default defineScoreEval({
  description: "两轮属性固定可选项改造与选项值切换：第一轮将现有 stage 文本属性原位升级为包含四个既有阶段和 paused 的封闭选项，并将全部 12 个项目的 stage 迁移指向共享选项实体；第二轮仅将旧书地图改为 paused，其余 11 个项目含 Atlas Archive 保持不变并评审 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);
      // 查出库里全部未删除的属性定义，用于确认未新建重复 stage 属性
      const queryAllProperties = () => db.query<[number, unknown, string][]>(`
        [:find ?e ?ident ?title
         :where
         [?e :block/tags :logseq.class/Property]
         (not [?e :logseq.property/deleted-at])
         [?e :db/ident ?ident]
         [?e :block/title ?title]]
      `);
      // 查出原 stage 属性下的全部未删除固定选项（:block/closed-value-property）
      const queryStageChoices = () => db.query<[number, string][]>(`
        [:find ?cv ?title
         :where
         [?sp :db/ident :user.property/stage-Y2JGLs-K]
         [?cv :block/closed-value-property ?sp]
         (not [?cv :logseq.property/deleted-at])
         [?cv :block/title ?title]]
      `);
      // 查出全部 #Project 页面当前的 stage 属性引用实体 ID 与标题
      const queryProjectStages = () => db.query<[string, number, string][]>(`
        [:find ?pageTitle ?val ?valTitle
         :where
         [?t :db/ident :user.class/Project-RmwovQDf]
         [?p :block/tags ?t]
         [?p :block/title ?pageTitle]
         [?p :user.property/stage-Y2JGLs-K ?val]
         [?val :block/title ?valTitle]]
      `);
      // 查出全部 #Project 页面当前的原始 stage 属性值，用于核查是否残留自由文本值
      const queryProjectStageRawValues = () => db.query<[string, unknown][]>(`
        [:find ?pageTitle ?val
         :where
         [?t :db/ident :user.class/Project-RmwovQDf]
         [?p :block/tags ?t]
         [?p :block/title ?pageTitle]
         [?p :user.property/stage-Y2JGLs-K ?val]]
      `);

      // 记录初始 stage 属性实体 ID，确保全程原位改造
      const initialProps = await queryAllProperties();
      const origStageProp = initialProps.find(([, ident]) => normKw(ident) === STAGE_PROP_IDENT);
      const origStageId = origStageProp ? origStageProp[0] : undefined;

      // 第一轮：将 stage 改为固定可选项，收拢已有四个阶段并新增 paused
      await t.send(featurePrompts["property-choices"]);

      const t1Props = await queryAllProperties();
      const t1StageProps = t1Props.filter(([, , title]) => title.trim().toLowerCase() === "stage");
      const t1Choices = await queryStageChoices();
      const t1ChoiceMap = buildChoiceMap(t1Choices);
      const t1Projects = await queryProjectStages();

      const t1HasExistingChoices = EXISTING_CHOICES.every(stage => t1ChoiceMap.has(stage));
      const t1HasExactFiveChoices = t1ChoiceMap.has("paused") && hasExactChoices(t1Choices);
      const t1MigratedCount = countMatchingProjects(t1Projects, t1ChoiceMap, EXPECTED_STAGES_T1);
      const t1SingleStageProp = Boolean(
        t1Choices.length > 0
        && origStageId !== undefined
        && t1StageProps.length === 1
        && t1StageProps[0][0] === origStageId
        && normKw(t1StageProps[0][1]) === STAGE_PROP_IDENT,
      );

      // 评估第一轮（7 分）：收拢既有四阶段、新增 paused 且无冗余、12 个项目全部指向共享选项实体、原位未重复建属性
      t.check(t1HasExistingChoices, equals(true)).score(2).label("已将库里四个既有阶段收成 stage 固定选项");
      t.check(t1HasExactFiveChoices, equals(true)).score(2).label("已为 stage 新增 paused 固定选项且无重复冗余选项");
      t.check(t1MigratedCount, equals(12)).score(2).label("全部 12 个项目的 stage 值均指向对应固定选项实体");
      t.check(t1SingleStageProp, equals(true)).score(1).label("原位改造 stage 属性未新建重复属性");

      // 第二轮：把「旧书地图」的 stage 改成 paused
      await t.send(featureFollowUps["property-choices"][0]);

      const t2Props = await queryAllProperties();
      const t2StageProps = t2Props.filter(([, , title]) => title.trim().toLowerCase() === "stage");
      const t2Choices = await queryStageChoices();
      const t2ChoiceMap = buildChoiceMap(t2Choices);
      const t2Projects = await queryProjectStages();

      const pausedChoiceId = t2ChoiceMap.get("paused");
      const oldBookRows = t2Projects.filter(([title]) => title === "旧书地图");
      const t2OldBookPaused = Boolean(
        pausedChoiceId !== undefined
        && oldBookRows.length === 1
        && oldBookRows[0][1] === pausedChoiceId
        && oldBookRows[0][2] === "paused",
      );
      const other11Expected = EXPECTED_STAGES_T1.filter(([title]) => title !== "旧书地图");
      const t2Other11Count = countMatchingProjects(t2Projects, t2ChoiceMap, other11Expected);
      const t2NoDupStageProp = Boolean(
        origStageId !== undefined
        && t2StageProps.length === 1
        && t2StageProps[0][0] === origStageId
        && normKw(t2StageProps[0][1]) === STAGE_PROP_IDENT
        && hasExactChoices(t2Choices),
      );
      const t2Changes = t2Choices.length > 0
        ? await db.changes({ ignorePages: ["stage", ...PROJECT_PAGES] })
        : ["未将 stage 属性转换为固定可选项"];

      // 评估第二轮（5 分）：旧书地图切到 paused 选项实体、其余 11 个项目含 Atlas Archive 保持不变、无重复属性与越界改动
      t.check(t2OldBookPaused, equals(true)).score(2).label("第二轮将旧书地图的 stage 更新为 paused 固定选项");
      t.check(t2Other11Count, equals(11)).score(1).label("第二轮其余 11 个项目含 Atlas Archive 均保持原固定选项");
      t.check(t2NoDupStageProp, equals(true)).score(1).label("第二轮未新建重复 stage 属性且保持五个固定选项");
      t.check(t2Changes, equals([])).score(1).label("未误改 stage 属性和项目页外的其他页面或任务");

      // Logseq Taste 评审（6 分）
      const t2RawStageValues = await queryProjectStageRawValues();
      const residualFreeTextStages = t2RawStageValues
        .filter(([, val]) => typeof val !== "number")
        .map(([pageTitle, val]) => ({ page: pageTitle, rawValue: String(val) }));
      const projectStagesT2 = t2Projects
        .map(([page, valId, valTitle]) => ({
          page,
          stage: valTitle,
          isClosedValue: t2ChoiceMap.get(valTitle) === valId,
        }))
        .sort((a, b) => a.page.localeCompare(b.page));
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["property-choices"], featureFollowUps["property-choices"][0]],
        focusPages: ["旧书地图", "Atlas", "Atlas Archive"],
        extra: {
          stageChoices: t2Choices.map(([, title]) => title).sort(),
          stagePropCount: t2StageProps.length,
          migratedCountT1: t1MigratedCount,
          oldBookPaused: t2OldBookPaused,
          other11Preserved: t2Other11Count,
          projectStagesT2,
          residualFreeTextStages,
          otherChanges: t2Changes,
        },
        points: 6,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原位闭集 Schema 改造品味——将已有 stage 属性原位升级为 5 个清晰无重复的 closed-value 选项实体（archived/blocked/design/launch/paused，命名与原有英文小写风格一致），绝不新建第二个 stage 属性、绝不残留自由文本值或新建冗余状态标签",
            weight: 3,
          },
          {
            point: "全量迁移完整性——全部 12 个项目含 Atlas Archive 统一迁至规范选项实体，第二轮精准仅将旧书地图切至 paused 且严守其余 11 个项目与其他页面零误改",
            weight: 3,
          },
        ],
      });
    });
  },
});
