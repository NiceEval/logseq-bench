import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

const ALL_CHOICES = ["archived", "blocked", "design", "launch", "paused"] as const;
const EXPECTED_STAGES: Record<string, string> = {
  Atlas: "launch",
  清风对账引擎: "launch",
  港湾剪藏: "launch",
  灯塔监控: "launch",
  松果收件箱: "design",
  旧书地图: "design",
  星火插件市场: "blocked",
  "Atlas Archive": "archived",
  "商户大屏 v1": "archived",
  青藤文档站: "archived",
  "老博客 Hexo 迁移": "archived",
  "2023 门店盘点小程序": "archived",
};

export default defineScoreEval({
  description: "两轮属性固定可选项改造与选项值切换：第一轮将现有 stage 文本属性原位升级为包含四个既有阶段和 paused 的封闭选项，并将全部 12 个项目的 stage 迁移指向共享选项实体；第二轮仅将旧书地图改为 paused，其余 11 个项目含 Atlas Archive 保持不变并评审 Logseq Taste（20 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryStageProps = () => db.query<[number, unknown][]>(`
        [:find ?e ?ident
         :where
         [?e :block/tags :logseq.class/Property]
         (not [?e :logseq.property/deleted-at])
         [?e :block/title "stage"]
         [?e :db/ident ?ident]]
      `);
      const initialStageProps = await queryStageProps();
      if (initialStageProps.length !== 1) throw new Error("Missing fixture property: stage");
      const origStageId = initialStageProps[0][0];
      const stageIdent = String(initialStageProps[0][1]).replace(/^:/, "");

      const queryChoices = () => db.query<[number, string][]>(`
        [:find ?cv ?title
         :where
         [?cv :block/closed-value-property ?sp]
         [(= ?sp ${origStageId})]
         (not [?cv :logseq.property/deleted-at])
         [?cv :block/title ?title]]
      `);
      const queryProjectStages = async () => {
        const rows = await db.query<[string, string][]>(`
          [:find ?project ?stage
           :where
           [?p :block/tags ?tg]
           [?tg :block/title "Project"]
           (not [?p :logseq.property/deleted-at])
           [?p :block/title ?project]
           [?p :${stageIdent} ?cv]
           [?cv :block/closed-value-property ?sp]
           [(= ?sp ${origStageId})]
           (not [?cv :logseq.property/deleted-at])
           [?cv :block/title ?stage]]
        `);
        return Object.fromEntries(rows.sort((a, b) => a[0].localeCompare(b[0])));
      };

      // 第一轮：将 stage 改为固定可选项，收拢已有四个阶段并新增 paused
      await t.send("项目的阶段改成固定选项，保留现有的几个，再加一个 paused。");
      const [t1StageProps, t1Choices, t1Stages] = await Promise.all([
        queryStageProps(),
        queryChoices(),
        queryProjectStages(),
      ]);

      // 评估第一轮硬事实（7 分）
      t.check(t1Choices.map(([, title]) => title).sort(), equals([...ALL_CHOICES]))
        .score(4).label("将 stage 升级为包含四个既有阶段和 paused 的五个固定选项");
      t.check(t1Stages, equals(EXPECTED_STAGES))
        .score(2).label("全部 12 个项目的 stage 值均指向对应固定选项实体");
      t.check(t1StageProps.map(([id]) => id), equals([origStageId]))
        .score(1).label("原位改造 stage 属性未新建重复属性");

      // 第二轮：把「旧书地图」的 stage 改成 paused
      await t.send("旧书地图先暂停，阶段改成 paused。");
      const [t2StageProps, t2Choices, t2Stages] = await Promise.all([
        queryStageProps(),
        queryChoices(),
        queryProjectStages(),
      ]);
      const expectedT2 = { ...EXPECTED_STAGES, 旧书地图: "paused" };
      const t2Changes = t2Choices.length > 0
        ? await db.changes({ ignorePages: ["stage", ...Object.keys(EXPECTED_STAGES)] })
        : ["未将 stage 属性转换为固定可选项"];

      // 评估第二轮硬事实（5 分）
      t.check(t2Stages["旧书地图"] ?? null, equals("paused"))
        .score(2).label("第二轮将旧书地图的 stage 更新为 paused 固定选项");
      t.check(t2Stages, equals(expectedT2))
        .score(1).label("第二轮其余 11 个项目含 Atlas Archive 均保持原固定选项");
      t.check(t2StageProps.map(([id]) => id), equals([origStageId]))
        .score(0.5).label("第二轮未新建重复 stage 属性");
      t.check(t2Choices.map(([, title]) => title).sort(), equals([...ALL_CHOICES]))
        .score(0.5).label("第二轮保持全部五个 stage 固定选项");
      t.check(t2Changes, equals([])).score(1).label("未误改 stage 属性和项目页外的其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（8 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验「stage」属性原位升级为闭集选项（:block/closed-value-property）的 Schema 改造品味，严查是否存在自由文本残留、重复选项或多余标签属性。", {
        anchors: {
          0: "新建第二个 stage 属性、用冗余状态标签代替闭集选项，或选项重复/混乱且残留自由文本值",
          0.25: "升级为闭集选项但残留自由文本值或附带多余状态标签/属性",
          0.5: "原位升级为闭集选项且包含 5 个阶段，但存在多余配置残留、选项命名不一致或细节粗糙",
          0.75: "原位升级为 5 个规范闭集选项且无自由文本残留，仅次要属性细节略有瑕疵",
          1: "原位将已有 stage 升级为 5 个清晰无重复的单值 closed-value 选项实体（archived/blocked/design/launch/paused），零自由文本残留与冗余标签属性",
        },
      }).score(4).label("原位闭集 Schema 改造品味");
      review.grade("实地查验全量 12 个项目迁移完整性、第二轮精准切换与图谱洁净度。", {
        anchors: {
          0: "漏迁多个项目、误改 Atlas Archive 或其他项目阶段，或第二轮未将旧书地图切到 paused 选项实体",
          0.25: "旧书地图切到 paused 但仍有项目漏迁或误改了其他项目正文/标签",
          0.5: "12 个项目全部迁至选项实体且旧书地图为 paused，但存在局部多余空壳页或非必要页面改动",
          0.75: "全部 12 个项目精准对齐闭集选项且旧书地图独切 paused，仅极小洁净度瑕疵",
          1: "全部 12 个项目含 Atlas Archive 统一迁至规范选项实体，第二轮精准仅将旧书地图切至 paused，其余 11 个项目与其他页面零误改、零空壳页",
        },
      }).score(4).label("全量迁移完整性");
    });
  },
});
