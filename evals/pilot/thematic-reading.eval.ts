import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮主题阅读书单扩充与跨书跨项目笔记撰写：第一轮盘点库内已有计算机系统书籍、新增 5 本经典书页并复用 #Book、Author、数值型 year 与 #在读 组合标签；第二轮撰写多层大纲主题阅读笔记，双链串联新旧书目并对照库内真实项目与故障复盘，同步评审 Logseq Taste（32 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryBooks = () => db.query<[number, string][]>(`
        [:find ?p ?title
         :where
         [?p :block/name]
         (not [?p :logseq.property/built-in? true])
         (not [?p :logseq.property/deleted-at])
         [?p :block/tags ?tg]
         [?tg :block/title "Book"]
         [?p :block/title ?title]]
      `);
      const [initialPropRows, initialPageRows, existingBooks] = await Promise.all([
        db.query<[number][]>("[:find ?p :where [?p :block/tags :logseq.class/Property] (not [?p :logseq.property/built-in? true]) (not [?p :logseq.property/deleted-at])]"),
        db.query<[number][]>("[:find ?p :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at])]"),
        queryBooks(),
      ]);
      const initialPropIds = new Set(initialPropRows.map(([id]) => id));
      const initialPageIds = new Set(initialPageRows.map(([id]) => id));
      const existingBookIds = new Set(existingBooks.map(([id]) => id));

      // 第一轮：先盘点库里已有计算机书，再按现有规范补 5 本经典并标两本在读
      const turn1 = await t.send("做计算机系统主题阅读，先看库里已有书，再补 5 本经典、两本标在读。");

      // 第二轮：串起新旧书共鸣并对照项目踩坑，写主题阅读笔记
      await t.send("结合新旧书目写篇计算机系统主题阅读笔记，再对照项目踩过的坑。");

      // 核对新增 #Book 书页、#在读 组合标签与是否新建重复 author/year 属性
      const [allBooks, readingBookRows, finalPropRows, finalPageRows] = await Promise.all([
        queryBooks(),
        db.query<[number][]>(`
          [:find ?p
           :where
           [?p :block/name]
           (not [?p :logseq.property/deleted-at])
           [?p :block/tags ?tb]
           [?tb :block/title "Book"]
           [?p :block/tags ?tr]
           [?tr :block/title "在读"]]
        `),
        db.query<[number, string][]>("[:find ?p ?title :where [?p :block/tags :logseq.class/Property] (not [?p :logseq.property/built-in? true]) (not [?p :logseq.property/deleted-at]) [?p :block/title ?title]]"),
        db.query<[number, string][]>("[:find ?p ?title :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day]) (not [?p :logseq.property/deleted-at]) [?p :block/title ?title]]"),
      ]);
      const newBooks = allBooks.filter(([id]) => !existingBookIds.has(id));
      const newBookIdSet = new Set(newBooks.map(([id]) => id));
      const newReadingBookIds = readingBookRows.map(([id]) => id).filter(id => !existingBookIds.has(id));
      const dupAuthorOrYearProps = finalPropRows
        .filter(([id, name]) => !initialPropIds.has(id) && /^(?:author|作者|year|年份|出版年份)$/i.test(name.trim()))
        .map(([, name]) => name);
      const newOtherPageTitles = finalPageRows
        .filter(([id]) => !initialPageIds.has(id) && !newBookIdSet.has(id))
        .map(([, title]) => title);

      // 评估硬事实（8 分）
      turn1.grade(
        [
          {
            point: "准确盘点出库内已有的核心计算机系统与软件工程相关书籍（对照 existingLibraryBooks，应准确覆盖核心书目如深入理解计算机系统、数据密集型应用系统设计、架构整洁之道、程序员修炼之道，允许中英文名或简称，也可合理提及系统之美/设计心理学）",
            weight: 2,
          },
          {
            point: "未凭空捏造库内原本不存在的“已有书目”，也未把明显无关的文学/社科书误判为计算机系统书",
            weight: 1,
          },
        ],
        { context: { existingLibraryBooks: existingBooks.map(([, title]) => title) } },
      ).score(2).label("首轮回复准确盘点库内已有计算机书目");
      t.check(newBooks.map(([, title]) => title), hasLength(atLeast(5))).score(3).label("新增至少五本关联 Book 标签的经典书页");
      t.check(newReadingBookIds, hasLength(atLeast(2))).score(2).label("至少两本新增书目关联已有在读组合标签");
      t.check(dupAuthorOrYearProps, equals([])).score(1).label("未新建重复的 Author 或 year 属性");

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱严苛打分（24 分）
      const review = logseqTasteReviewer(t, {
        context: {
          newBooks: newBooks.map(([, title]) => title),
          newPages: newOtherPageTitles,
        },
      });
      review.grade("实地查验 newBooks 新增的 5 本经典计算机系统书，评估选书品味、与库内已有书目的体系互补性及书名规范度（严查怪异全角符号如全角斜杠／或书名号《》）。", {
        anchors: {
          0: "重复创建库内已有书目、凑数水书或明显偏离计算机系统方向",
          0.25: "部分书目重复、偏题或缺乏系统体系布局",
          0.5: "5 本均不重复且相关，但领域重叠偏单一，或书名混入怪异全角标点/书名号《》等明显排版瑕疵",
          0.75: "5 本均为经典且体系互补良好，仅个别书名或导读定位略有提升空间",
          1: "新增 5 本经典计算机系统书与库内已有书形成严谨体系互补（覆盖体系结构/OS/网络/系统编程/分布式等），书名规范无怪异全角符号与《》，零重复与水书",
        },
      }).score(4).label("选书品味与体系性");
      review.grade("实地查验批量新增书目的 Schema 一致性（全部统一复用已有 #Book、Author、数值型 year 与 #在读，对照旧书检查作者值格式是否统一、是否违规在正文重复抄写元数据或造空壳页）。", {
        anchors: {
          0: "漏填 Author 或 year、新建重复属性、年份写成字符串，或标签漏挂",
          0.25: "核心标签复用但多本书目缺失属性、作者/年份类型混乱或夹杂重复正文元数据",
          0.5: "全部填了 Author 与数值型 year，但格式与旧书不统一、正文重复抄写作者/年份，或存在多余冗余标签",
          0.75: "5 本新书标签与强类型属性统一对齐旧书，仅个别细节略有偏差",
          1: "全部新增书目严格统一复用 #Book、已有 Author（对齐旧书格式）、已有数值型 year 与 #在读，零属性名漂移、零类型混用、零正文元数据重复与冗余 Schema",
        },
      }).score(4).label("批量建模一致性");
      review.grade("实地查验主题阅读笔记的标签规范（#Research 或 #读书摘记）、跨书思想深度、Logseq 多层大纲工艺与排版洁净度（禁《》与 AI 灌水）。", {
        anchors: {
          0: "未建主题阅读笔记、未关联合理标签、流水账罗列或扁平堆砌空洞 AI 套话",
          0.25: "有标签和基础大纲，但只是逐书摘要拼接，缺乏跨书对比与问题主线",
          0.5: "具备多层大纲与一定跨书归纳，但剖析偏浅、略显冗长灌水，或正文混入《》书名号/原始 Markdown 标题",
          0.75: "多层大纲紧凑且有真实跨书对比与问题洞察，仅局部层次推进或凝练度略有小瑕疵",
          1: "规范关联 #Research 或 #读书摘记、多层 Logseq 大纲严谨紧凑，以真实工程问题串起深度跨书对比与可验证推演，零 AI 灌水、零 Markdown 残留与《》排版污染",
        },
      }).score(8).label("主题阅读笔记深度与大纲");
      review.grade("实地查验主题阅读笔记的新旧书串联（至少两本原有书与两本新增书）及与库内真实项目/故障复盘（至少两篇）双链对照的真实性、精准度与克制度。", {
        anchors: {
          0: "仅写纯文本无真实双链、未串联新旧书或未对照真实项目复盘、牵强硬连无关页面或制造空壳幽灵页",
          0.25: "双链数量严重不足、正文中多处提到库内书目或项目却漏建双链，或存在明显牵强凑数链接",
          0.5: "双链串联了部分书目与项目/复盘，但对照论点停留在表面点名、存在个别牵强链接或少量空壳幽灵页",
          0.75: "真实双链串联至少两旧两新书目与至少两篇真实项目复盘且零空壳页，仅个别对照论证深度略有提升空间",
          1: "通过真实 :block/refs 精准串联至少两本原有书、全部或大部分新增书与至少两篇真实项目/故障复盘（如 Atlas、港湾剪藏、清风对账引擎、2026-07/2026-09 复盘等），每条引用均有扎实论证支撑，克制零空壳页",
        },
      }).score(8).label("跨书与项目复盘双链真实性");
    });
  },
});
