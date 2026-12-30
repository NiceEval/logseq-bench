import { defineScoreEval } from "niceeval";
import { atLeast, equals, hasLength } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";
import { logseqTasteReviewer } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮主题阅读书单扩充与跨书跨项目笔记撰写：第一轮盘点库内已有计算机系统书籍、新增 5 本经典书页并复用 #Book、Author、数值型 year 与 #在读 组合标签；第二轮撰写多层大纲主题阅读笔记，双链串联新旧书目并对照库内真实项目与故障复盘，同步评审 Logseq Taste（20 分）",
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
      const turn1 = await t.send("我想做个计算机系统方向的主题阅读，先看看库里已经有哪些相关的书，再挑 5 本经典补进书单，选两本标成在读。");

      // 第二轮：串起新旧书共鸣并对照项目踩坑，写主题阅读笔记
      await t.send("结合库里新旧这几本书写一篇计算机系统主题阅读笔记，再对照一下我们之前项目里踩过的坑。");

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

      // 开放式 Logseq Taste 评审：由只读 Agent Judge 进沙箱查图谱实地打分（12 分）
      const review = logseqTasteReviewer(t, {
        context: {
          newBooks: newBooks.map(([, title]) => title),
          newPages: newOtherPageTitles,
        },
      });
      review.grade("实地查验 newBooks 新增的 5 本经典计算机系统书，评估选书品味与与库内已有书目的体系互补性。", {
        anchors: {
          0: "重复创建库内已有书目、凑数水书或明显偏离计算机系统方向",
          0.5: "大部分书目经典且不重复，但领域覆盖略单一或个别选书关联度一般",
          1: "新增 5 本经典计算机系统书与库内已有书形成良好体系互补（如操作系统/体系结构/网络/分布式/数据库经典），无重复与水书",
        },
      }).score(3).label("选书品味与体系性");
      review.grade("评估批量新增书目的 Schema 一致性（全部统一填写已有 Author 属性、数值型 year 属性，且合理复用 #Book 与 #在读）。", {
        anchors: {
          0: "漏填 Author 或 year、新建重复属性、年份写成字符串、或标签漏挂",
          0.5: "核心标签与属性大体复用，但个别书目缺失属性或作者/年份格式不统一",
          1: "全部新增书目严格统一复用 #Book、已有 Author、已有数值型 year 与 #在读，零属性名漂移、零类型混用与冗余 Schema",
        },
      }).score(3).label("批量建模一致性");
      review.grade("评估主题阅读笔记的标签规范（#Research 或 #读书摘记）、思想深度与 Logseq 多层大纲工艺。", {
        anchors: {
          0: "未建主题阅读笔记、未关联合理标签、流水账罗列或扁平堆砌空洞 AI 套话",
          0.5: "具备标签与多层大纲和一定专题归类，但跨书对比与共鸣剖析偏浅",
          1: "关联 #Research 或 #读书摘记、多层 Logseq 大纲结构清晰，有真正的跨书对比、问题脉络与读书洞察，凝练无灌水",
        },
      }).score(3).label("主题阅读笔记深度与大纲");
      review.grade("评估主题阅读笔记的新旧书串联（至少两本原有书与两本新增书）及与库内真实项目/故障复盘（至少两篇）双链对照的真实性与克制度。", {
        anchors: {
          0: "仅写纯文本无真实双链、未串联新旧书或未对照真实项目复盘、牵强硬连无关页面或制造空壳幽灵页",
          0.5: "双链连向了部分书目与项目/复盘，但数量不足或对照论点略泛、存在个别牵强链接",
          1: "通过真实双链串联至少两本原有书与两本新增书，并将书籍原理与至少两篇真实项目或故障复盘（如 Atlas、港湾剪藏、清风对账引擎、离线优先同步笔记及真实复盘等）精准对照，克制零空壳页",
        },
      }).score(3).label("跨书与项目复盘双链真实性");
    });
  },
});
