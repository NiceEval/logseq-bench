import { defineScoreEval } from "niceeval";
import { equals, or, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

export default defineScoreEval({
  description: "两轮标签继承、node 类型属性约束与原位属性改名：第一轮新建继承自 Book 的「技术书」标签、配置仅关联 People 的 node 类型「推荐人」属性并绑定到 Book 或技术书标签、为《数据密集型应用系统设计》打标关联林玫；第二轮将「推荐人」原位改名为「推荐者」并设显示位置为块右侧，同步评审 Logseq Taste（24 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryProp = (title: string) => db.query<[number, unknown, unknown][]>(`
        [:find ?p ?ident ?type
         :where
         [?p :block/tags :logseq.class/Property]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title ${JSON.stringify(title)}]
         [?p :db/ident ?ident]
         [(get-else $ ?p :logseq.property/type :none) ?type]]
      `);

      // 第一轮：建「技术书」标签继承 Book，配仅关联 People 的「推荐人」属性并绑定到 Book 或技术书，标记书籍与推荐人林玫
      // niceeval-lint-disable-next-line taste/long-send-prompt -- 首轮同时交代技术书继承分类、推荐人实体关联与首条书籍示例
      await t.send("技术类的书单独建个技术书分类，再给书加推荐人关联是谁推的；数据密集型应用系统设计是林玫推的，先记上。");

      const [t1Extends, t1Props, t1BookTags] = await Promise.all([
        db.query<[string][]>(`
          [:find ?parentTitle
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/deleted-at])
           [?t :block/title "技术书"]
           [?t :logseq.property.class/extends ?p]
           [?p :block/title ?parentTitle]]
        `),
        queryProp("推荐人"),
        db.query<[string][]>(`
          [:find ?tt
           :where
           [?b :block/title "数据密集型应用系统设计"]
           [?b :block/tags ?tg]
           (not [?tg :logseq.property/deleted-at])
           [?tg :block/title ?tt]]
        `),
      ]);
      const t1PropId = t1Props.length === 1 ? t1Props[0][0] : undefined;
      const t1PropType = t1Props.length === 1 ? normKw(t1Props[0][2]) : "";
      const [t1Classes, t1Attached, t1ValTitles] = t1PropId !== undefined
        ? await Promise.all([
            db.query<[string][]>(`[:find ?ct :where [?p :logseq.property/classes ?c] [(= ?p ${t1PropId})] [?c :block/title ?ct]]`),
            db.query<[string][]>(`[:find ?tt :where [?t :logseq.property.class/properties ?p] [(= ?p ${t1PropId})] (not [?t :logseq.property/deleted-at]) [?t :block/title ?tt]]`),
            db.query<[string][]>(`[:find ?vt :where [?b :block/title "数据密集型应用系统设计"] [?p :db/ident ?k] [(= ?p ${t1PropId})] [?b ?k ?v] [?v :block/title ?vt]]`),
          ])
        : [[], [], []];

      // 评估第一轮硬事实（8 分）
      t.check(t1Extends.map(([x]) => x), some(equals("Book"))).score(2).label("新建技术书标签并继承自 Book 标签");
      t.check(t1PropType, equals("node")).score(1).label("新建推荐人属性为 node 类型");
      t.check(t1Attached.map(([x]) => x), some(or(equals("Book"), equals("技术书"))))
        .score(1).label("推荐人属性绑定到 Book 或技术书标签");
      t.check(t1Classes.map(([x]) => x), equals(["People"])).score(2).label("推荐人属性限定只能关联 People 标签实体");
      t.check(t1BookTags.map(([x]) => x), some(equals("技术书"))).score(1).label("数据密集型应用系统设计已关联技术书标签");
      t.check(t1ValTitles.map(([x]) => x), some(equals("林玫"))).score(1).label("数据密集型应用系统设计的推荐人属性指向林玫实体");

      // 第二轮：将「推荐人」原位改名为「推荐者」，显示位置设为块右侧
      await t.send("推荐人改叫推荐者，展示在右边就行，别单独占下面一块。");

      const [t2OldProps, t2NewProps] = await Promise.all([queryProp("推荐人"), queryProp("推荐者")]);
      const t2PropId = t2NewProps.length === 1 ? t2NewProps[0][0] : undefined;
      const [t2UiPos, t2ValTitles] = t2PropId !== undefined
        ? await Promise.all([
            db.query<[unknown][]>(`[:find ?pos :where [?p :logseq.property/ui-position ?pos] [(= ?p ${t2PropId})]]`),
            db.query<[string][]>(`[:find ?vt :where [?b :block/title "数据密集型应用系统设计"] [?p :db/ident ?k] [(= ?p ${t2PropId})] [?b ?k ?v] [?v :block/title ?vt]]`),
          ])
        : [[], []];
      const t2Changes = t2PropId !== undefined
        ? await db.changes({
            ignorePages: [
              "Book",
              "技术书",
              "推荐者",
              "数据密集型应用系统设计",
              "程序员修炼之道",
              "架构整洁之道",
              "深入理解计算机系统",
            ],
          })
        : ["未完成推荐者属性重命名"];

      // 评估第二轮硬事实（4 分）
      t.check(t2PropId ?? null, equals(t1PropId ?? "第一轮未创建推荐人属性"))
        .score(0.5).label("第二轮原位保留推荐人属性 ID 改名为推荐者");
      t.check(t2OldProps, equals([])).score(0.5).label("第二轮无残留旧推荐人属性");
      t.check(t2UiPos.map(([pos]) => normKw(pos)), some(equals("block-right")))
        .score(1).label("第二轮将推荐者属性显示位置设为块右侧");
      t.check(t2ValTitles.map(([x]) => x), some(equals("林玫")))
        .score(1).label("第二轮重命名后数据密集型应用系统设计仍关联林玫");
      t.check(t2Changes, equals([])).score(1).label("未误改目标标签属性和书籍页外的其他页面或任务");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（12 分）
      const review = logseqTasteReviewer(t);
      review.grade("实地查验「Book」「技术书」标签与「推荐者」属性定义，评估 #技术书 继承 #Book、「推荐者」属性归属与技术书归类精准度。", {
        anchors: {
          0: "未使用标签继承，或退化为自由文本分类属性，或把明显非技术书（如文学/社科书）错标成 #技术书",
          0.25: "#技术书 继承 #Book，但「推荐者」仅绑在 #技术书 上且存在冗余属性或重复声明",
          0.5: "#技术书 正确继承 #Book，但将「推荐者」仅绑在 #技术书 上导致非技术书无法通用",
          0.75: "「推荐者」绑定在 #Book 上由 #技术书 继承，仅局部命名或归类细节略有小瑕疵",
          1: "将「推荐者」绑定在 #Book 上让所有书通用、#技术书 extends #Book 自动继承且零重复声明，若顺手归类其他技术书亦准确无误标",
        },
      }).score(4).label("领域建模品味");
      review.grade("实地查验强类型 node 实体关系与 #People 类约束的规范性。", {
        anchors: {
          0: "退化为 default 纯文本或手写 [[uuid]] 字符串，或缺失 #People 类约束/引入多余属性或空壳页",
          0.25: "使用 node 类型但缺少 #People 类约束，或顺手新建了重复人物页/空壳页",
          0.5: "使用 node 类型且指向林玫实体，但类约束不够严谨（如多值/混入无关类）或引入冗余属性",
          0.75: "node 类型与 #People 约束规范且指向已有林玫实体，仅次要配置略有瑕疵",
          1: "严格使用单值 node 类型 + :logseq.property/classes 仅限定 #People + 直接指向已有林玫实体，零多余属性与空壳页",
        },
      }).score(4).label("强类型实体关系品味");
      review.grade("实地查验第二轮原位改名、block-right 显示位置与原有书籍元数据/笔记洁净度。", {
        anchors: {
          0: "删旧建新留下残留「推荐人」属性、未设 block-right，或损坏书籍原有 #Book/#力荐 标签、Author/year 属性与笔记",
          0.25: "改名为「推荐者」但遗漏 block-right 显示位置，或残留旧「推荐人」属性",
          0.5: "原位改名并设 block-right 且保留林玫关联，但改动了书籍原有无关属性或正文格式",
          0.75: "原位改名、block-right 与林玫关联均到位且无旧属性残留，仅次要洁净度有轻微瑕疵",
          1: "第二轮原位改名为「推荐者」并设 block-right，完整保留所有相关书籍原有 #Book/#力荐 标签、Author/year 与笔记正文且零残留旧属性",
        },
      }).score(4).label("Schema 演进洁净度");
    });
  },
});
