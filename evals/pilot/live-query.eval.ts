import { defineScoreEval } from "niceeval";
import { equals, isDefined } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");
const normUuid = (value: unknown) =>
  String(value ?? "").trim().replace(/^#uuid\s+"([^"]+)"$/i, "$1").toLowerCase();
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 校验 Logseq Query DSL 为单个括号配平的 S 表达式，排除纯文本与已弃用的 {{query}} 宏
function hasBalancedQuerySyntax(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("(") || /\{\{\s*query\b/i.test(trimmed)) return false;
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let sawParen = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") {
      inString = true;
    } else if (ch === "(" || ch === "[" || ch === "{") {
      if (ch === "(") sawParen = true;
      stack.push(ch);
    } else if (ch === ")" || ch === "]" || ch === "}") {
      const open = stack.pop();
      if (
        (ch === ")" && open !== "(")
        || (ch === "]" && open !== "[")
        || (ch === "}" && open !== "{")
      ) {
        return false;
      }
      if (stack.length === 0 && i < trimmed.length - 1) return false;
    }
  }
  return !inString && sawParen && stack.length === 0;
}

// 校验 Query DSL 通过标签引用、UUID、ident 或 (tags ...) 筛选 Project 标签
function filtersProjectTag(raw: string, resolved: string, projectUuid: string, projectIdent: string): boolean {
  const byRef = /(?:^|[\s(\[])(?:#?\[\[Project\]\]|#Project(?=$|[\s)\]]))/i.test(resolved);
  const byUuid = projectUuid.length > 0 && raw.toLowerCase().includes(projectUuid);
  const byIdent = projectIdent.length > 0 && new RegExp(`:?${escapeRe(projectIdent)}(?=$|[\\s)\\]])`).test(raw);
  const byTagsClause = /\(\s*tags\s+(?:(?:#\{|\[|\()\s*)?(?::?"?#?\[*Project\]*"?|:?user\.class\/Project\S*)/i.test(resolved);
  return byRef || byUuid || byIdent || byTagsClause;
}

// 校验 Query DSL 包含合法的 (property :stage "<value>") 过滤子句
function filtersStageValue(resolved: string, stageIdent: string, stageValue: string): boolean {
  const propPattern = stageIdent.length > 0
    ? `(?::?stage|"stage"|:?${escapeRe(stageIdent)})`
    : `(?::?stage|"stage")`;
  const val = escapeRe(stageValue);
  const re = new RegExp(
    `\\(\\s*(?:private-)?property\\s+${propPattern}\\s+(?:"${val}"|${val}|\\[\\[${val}\\]\\]|#${val})\\s*\\)`,
  );
  return re.test(resolved);
}

export default defineScoreEval({
  description: "两轮原生 #Query 动态查询创建与原位更新：第一轮在项目页新增自动更新的上线中项目列表（Project + stage=launch）；第二轮原位改写同一查询块为 design 或 blocked 阶段的 or 条件，保持原有全部项目动态查询与其余页面不受影响并评审 Logseq Taste（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);
      // 查出项目页上所有带 :logseq.class/Query 标签的块
      const queryProjectQueryBlocks = () => db.query<[number, string][]>(`
        [:find ?b ?title
         :where
         [?p :block/title "项目"]
         [?b :block/page ?p]
         [?b :block/tags :logseq.class/Query]
         (not [?b :logseq.property/deleted-at])
         [(get-else $ ?b :block/title "") ?title]]
      `);
      // 查出项目页上每个 #Query 块通过 :logseq.property/query 指向的 DSL 子块文本
      const queryProjectQueryDsls = () => db.query<[number, number, string][]>(`
        [:find ?b ?qb ?qText
         :where
         [?p :block/title "项目"]
         [?b :block/page ?p]
         [?b :block/tags :logseq.class/Query]
         (not [?b :logseq.property/deleted-at])
         [?b :logseq.property/query ?qb]
         [?qb :block/title ?qText]]
      `);

      // 读取初始锚点：Project 标签 UUID/ident、stage 属性 ident 以及项目页原有动态查询块
      const projectTagRows = await db.query<[number, unknown, unknown][]>(`
        [:find ?t ?ident ?uuid
         :where
         [?t :block/title "Project"]
         [?t :block/tags :logseq.class/Tag]
         [?t :db/ident ?ident]
         [?t :block/uuid ?uuid]]
      `);
      const stagePropRows = await db.query<[number, unknown][]>(`
        [:find ?p ?ident
         :where
         [?p :block/title "stage"]
         [?p :block/tags :logseq.class/Property]
         [?p :db/ident ?ident]]
      `);
      const projectIdent = projectTagRows[0] ? normKw(projectTagRows[0][1]) : "";
      const projectUuid = projectTagRows[0] ? normUuid(projectTagRows[0][2]) : "";
      const stageIdent = stagePropRows[0] ? normKw(stagePropRows[0][1]) : "";

      const initialBlocks = await queryProjectQueryBlocks();
      const initialDsls = await queryProjectQueryDsls();
      const initialQueryIds = new Set(initialBlocks.map(([id]) => id));
      const origBlock = initialBlocks.find(([, title]) => title === "全部项目（动态查询）");
      const origId = origBlock ? origBlock[0] : undefined;
      const origDslRow = origId !== undefined ? initialDsls.find(([id]) => id === origId) : undefined;
      const origDsl = origDslRow ? origDslRow[2] : "";

      // 第一轮：在项目页新增筛选 launch 阶段项目的动态查询
      await t.send(featurePrompts["live-query"]);

      const t1Blocks = await queryProjectQueryBlocks();
      const t1Dsls = await queryProjectQueryDsls();
      const t1DslMap = new Map(t1Dsls.map(([id, , text]) => [id, text] as const));
      const t1AddedBlocks = t1Blocks.filter(([id]) => !initialQueryIds.has(id));
      const t1AddedBlock = t1AddedBlocks.find(([id]) => {
        const text = t1DslMap.get(id);
        return typeof text === "string" && text.trim().length > 0;
      });
      const t1NewQueryId = t1AddedBlock ? t1AddedBlock[0] : undefined;
      const t1DslRaw = t1NewQueryId !== undefined ? (t1DslMap.get(t1NewQueryId) ?? "") : "";
      const t1DslResolved = t1DslRaw.length > 0 ? await db.resolveRefs(t1DslRaw) : "";
      const t1SyntaxOk = hasBalancedQuerySyntax(t1DslRaw);
      const t1HasAndAndProject = t1SyntaxOk
        && /\(\s*and\b/i.test(t1DslResolved)
        && filtersProjectTag(t1DslRaw, t1DslResolved, projectUuid, projectIdent);
      const t1StageLaunch = t1SyntaxOk && filtersStageValue(t1DslResolved, stageIdent, "launch");

      // 评估第一轮（5 分）：新增原生 #Query 块、DSL 语法合法并筛选 Project + stage=launch
      t.check(t1AddedBlock, isDefined()).score(2).label("项目页新增原生 Query 动态查询块");
      t.check(t1HasAndAndProject, equals(true)).score(1).label("第一轮动态查询语法合法且筛选 Project 标签");
      t.check(t1StageLaunch, equals(true)).score(2).label("第一轮动态查询按 stage 为 launch 过滤");

      // 第二轮：原位修改该动态查询，改为只看 design 或 blocked 阶段的项目
      await t.send(featureFollowUps["live-query"][0]);

      const t2Blocks = await queryProjectQueryBlocks();
      const t2Dsls = await queryProjectQueryDsls();
      const t2DslMap = new Map(t2Dsls.map(([id, , text]) => [id, text] as const));
      const t2BlockMap = new Map(t2Blocks.map(([id, title]) => [id, title] as const));
      const t2AddedBlocks = t2Blocks.filter(([id]) => !initialQueryIds.has(id));

      const t2InPlace = Boolean(
        t1NewQueryId !== undefined
        && t2BlockMap.has(t1NewQueryId)
        && t2AddedBlocks.length === 1,
      );
      const t2TargetId = t1NewQueryId !== undefined && t2BlockMap.has(t1NewQueryId)
        ? t1NewQueryId
        : (t2AddedBlocks[0] ? t2AddedBlocks[0][0] : undefined);
      const t2DslRaw = t2TargetId !== undefined ? (t2DslMap.get(t2TargetId) ?? "") : "";
      const t2DslResolved = t2DslRaw.length > 0 ? await db.resolveRefs(t2DslRaw) : "";
      const t2SyntaxOk = hasBalancedQuerySyntax(t2DslRaw);
      const t2SyntaxAndProject = t2SyntaxOk
        && /\(\s*and\b/i.test(t2DslResolved)
        && /\(\s*or\b/i.test(t2DslResolved)
        && filtersProjectTag(t2DslRaw, t2DslResolved, projectUuid, projectIdent);
      const t2DesignOrBlocked = t2SyntaxOk
        && /\(\s*or\b/i.test(t2DslResolved)
        && filtersStageValue(t2DslResolved, stageIdent, "design")
        && filtersStageValue(t2DslResolved, stageIdent, "blocked");
      const t2NoLaunch = t2DslRaw.length > 0 && !/\blaunch\b/i.test(t2DslResolved);

      const origUntouched = Boolean(
        (t1AddedBlock || t2TargetId !== undefined)
        && origId !== undefined
        && t2BlockMap.get(origId) === "全部项目（动态查询）"
        && t2DslMap.get(origId) === origDsl,
      );
      const changes = t1AddedBlock || t2TargetId !== undefined
        ? await db.changes({ ignorePages: ["项目"] })
        : ["未在项目页新增原生 Query 动态查询块"];

      // 评估第二轮（7 分）：原位保留块 ID、合法 or 语法筛选 design/blocked、移除 launch、原查询与其余页面不受影响
      t.check(t2InPlace, equals(true)).score(1).label("第二轮原位更新动态查询保留原块 ID");
      t.check(t2SyntaxAndProject, equals(true)).score(1).label("第二轮动态查询语法合法且保持筛选 Project");
      t.check(t2DesignOrBlocked, equals(true)).score(2).label("第二轮动态查询改为 or 筛选 design 或 blocked 阶段");
      t.check(t2NoLaunch, equals(true)).score(1).label("第二轮动态查询已移除 launch 过滤条件");
      t.check(origUntouched, equals(true)).score(1).label("原有全部项目动态查询块与条件保持不变");
      t.check(changes, equals([])).score(1).label("未误改项目页外的其他页面或任务");

      // Logseq Taste 评审（4 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["live-query"], featureFollowUps["live-query"][0]],
        focusPages: ["项目"],
        extra: {
          existingQueryStyle: "全部项目（动态查询）",
          origDsl,
          t1QueryTitle: t1AddedBlock ? t1AddedBlock[1] : null,
          t1DslRaw,
          t1Dsl: t1DslResolved,
          t2QueryTitle: t2TargetId !== undefined ? (t2BlockMap.get(t2TargetId) ?? null) : null,
          t2DslRaw,
          t2Dsl: t2DslResolved,
          addedQueryBlockCountT2: t2AddedBlocks.length,
          updatedInPlace: t2InPlace,
          originalQueryUntouched: origUntouched,
          otherChanges: changes,
        },
        points: 4,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原生 #Query 块命名对齐库内「全部项目（动态查询）」风格且随第二轮条件自然同步更新，使用简洁可读的 (and ...) / (or ...) Logseq Query DSL 并复用既有 #Project 标签与 stage 属性，绝不用废弃的 {{query}} 宏、静态手抄列表或硬编码脆弱内部 ID，也不新建冗余标签或属性",
            weight: 2,
          },
          {
            point: "第二轮原位更新同一查询块并保留块 ID，不删旧建新、不留孤儿查询块，完整保持原有「全部项目（动态查询）」与项目页大纲整洁，零误改无关页面",
            weight: 2,
          },
        ],
      });
    });
  },
});
