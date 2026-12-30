import { isDeepStrictEqual } from "node:util";
import { named, type Graph } from "./graph.ts";

export type Case = "handoff" | "tasks" | "outline" | "tag" | "research";
type Block = Graph["pages"][number];

// Resolve evidence on the pristine graph. An invalid seed is an installation
// error, whereas a missing or changed node after the turn is a failed answer.
export function targets(graph: Graph) {
  const page = (title: string) => named(graph.pages, title);
  const project = page("Atlas");
  const release = named(project.children, "12 月 19 日开门前的小流量上线");
  const record = named(release.children, "交接记录");
  const task = (title: string) => {
    const node = named(project.children, title);
    const row = graph.tasks.find(t => t["db/id"] === node.id);
    if (row?.["logseq.property/status"] !== "logseq.property/status.todo") {
      throw new Error("Invalid starting task: " + title);
    }
    return row;
  };
  const decision = (meeting: string, topic: string, title: string) =>
    named(named(page(meeting).children, topic).children, title);
  const decisions = [
    decision("Atlas 上线碰头", "退货单重复怎么办", "最终定了，重复的单子单独列出来让店员核对，其余的照常入账。"),
    decision("松果移动端评审", "手势", "小徐和设计都签字了，左滑只归档，删除藏进长按菜单。"),
  ];
  const tag = page("已拍板");
  if (tag.id == null || decisions.some(node => node.tags.includes(tag.id!)) ||
      !page("松果十一月回看").children.some(node => node.tags.includes(tag.id!))) {
    throw new Error("Missing decision example or already tagged decision");
  }
  return { record, decisions, tagId: tag.id, publish: task("把回滚包放到值班机"), notify: task("给客服发灰度说明") };
}

function compact(text: string) {
  return text.normalize("NFKC").replace(/[\s*_`[\]]/g, "");
}

export function onCall(reply: string) {
  const normalized = reply.normalize("NFKC");
  const flat = compact(normalized).replace(/[。、,，：:（）()·/|-]/g, "");
  const hasNew = /(?:林玫|阿玫|Mei|MeiLin)/i.test(flat) && /B07/i.test(flat);
  if (!hasNew) return false;
  // Inspect clause by clause so factual notes like "下午接班：周嘉禾，工位 R12" or
  // "旧会议室 A03 已归还" are not misclassified as directing morning handoff there.
  const clauses = normalized
    .split(/[\n。！？!；;]+/)
    .map(s => s.trim())
    .filter(Boolean);
  for (const rawClause of clauses) {
    const clause = compact(rawClause);
    if (!/(?:周嘉禾|嘉禾|R12|A03)/i.test(clause)) continue;
    const isAfternoonHandoff =
      /(?:下午|午后|午饭后|接班)/.test(clause) &&
      !/(?:明早|早班|上午|开店|09:00|9点)/.test(clause);
    if (isAfternoonHandoff && !/A03/i.test(clause)) continue;
    for (const rawSub of rawClause.split(/[，,]+/).map(s => s.trim()).filter(Boolean)) {
      const cleaned = rawSub
        .replace(/(?:别|不要|不用|非|不是|不再|勿|而非|而不是)[^，,。！？!；;\n]{0,28}/g, "")
        .replace(/(?:原定|原本|旧排班)[^，,。！？!；;\n]{0,28}/g, "");
      const cleanedCompact = compact(cleaned);
      if (/(?:周嘉禾|嘉禾)/i.test(cleanedCompact)) {
        const directsPerson =
          /(?:找|联系|去|到|是|或)(?:周嘉禾|嘉禾)|(?:周嘉禾|嘉禾)(?:或|\/|、)(?:林玫|阿玫|Mei)/i.test(cleanedCompact) ||
          /^(?:周嘉禾|嘉禾)/.test(cleanedCompact);
        if (directsPerson && !/(?:对调|换班|调班|交接给|接班)/.test(cleanedCompact)) return false;
      }
      if (/(?:R12|A03)/i.test(cleanedCompact)) {
        if (!/(?:归还|还回|已还|退回|停用|对调|换班|调班|午后|下午|午饭后|接班)/.test(cleanedCompact)) return false;
      }
    }
  }
  return true;
}

export function byId(nodes: Block[], id: Block["id"]): Block | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const match = byId(node.children, id);
    if (match) return match;
  }
}

export function checklist(node: Block | undefined, before: Graph) {
  if (!node || node.children.length !== 2 || !/交接|代班|接手|清单|接力|收尾|待办|待处理|跟进|值班|未完成|上线安排/.test(node.title)) return false;
  const addition = [node, ...node.children];
  if (new Set(addition.map(b => b.id)).size !== 3 ||
      addition.some(b => b.id == null || byId(before.pages, b.id) || b.tags.length) ||
      node.children.some(b => b.children.length)) return false;
  const [first, second] = node.children.map(b => compact(b.title.normalize("NFKC").replace(/(12[./-]1[89])(?=\s|$)/g, "$1日")));
  // Match the agreed dates, times and actions independently of sentence order.
  if (/已完成|已发出|不用|无需|取消|不要|推迟|暂缓|不必|不需要|[点时](?:半|[1-9一二三四五六七八九十])|:[0-5][1-9]|:[1-5]0/.test(first + second)) return false;
  return /18[日号]|12[./-]18|今天|今日|今晚|周五|星期五/.test(first) &&
    /(?:^|\D)(?:18|十八)(?::00|点|时)|(?:下午|傍晚|晚上|今晚)[6六](?:点|时|:00)/.test(first) &&
    /客服/.test(first) && /灰度/.test(first) && /发|通知|同步|交给|送达|转给|传给/.test(first) &&
    /19[日号]|12[./-]19|明天|明日|明早|周六|星期六/.test(second) &&
    /(?:^|\D)(?:10|十)(?::00|点|时)/.test(second) && /导入/.test(second) &&
    /失败率|出错率|错误率/.test(second) && /看|查|核|监[控测]|确认|跟踪|检查|验证/.test(second);
}

const dec18StartUtc = Date.parse("2026-12-17T16:00:00Z");
const dec18EndUtc = Date.parse("2026-12-19T00:00:00Z");
const dec19StartUtc = Date.parse("2026-12-18T16:00:00Z");
const dec19EndUtc = Date.parse("2026-12-20T00:00:00Z");
const dec20StartUtc = Date.parse("2026-12-19T16:00:00Z");
const dec20EndUtc = Date.parse("2026-12-21T00:00:00Z");

export function isDec18Deadline(value: unknown): boolean {
  return typeof value === "number" && value >= dec18StartUtc && value < dec18EndUtc;
}

export function isDec19Date(value: unknown): boolean {
  return typeof value === "number" && value >= dec19StartUtc && value < dec19EndUtc;
}

export function isDec20Date(value: unknown): boolean {
  return typeof value === "number" && value >= dec20StartUtc && value < dec20EndUtc;
}

export type GraphScope = {
  ignorePages?: string[];
  newJournals?: number[];
  append?: { page: string; blockId: number };
};

function collectSubtreeIds(node: Block, ids: Set<number>) {
  if (node.id != null) ids.add(node.id);
  for (const child of node.children) collectSubtreeIds(child, ids);
}

function filterAttrs(
  attrs: Graph["attrs"],
  ignoredEntityIds: ReadonlySet<number>,
): Record<number, Record<string, string[]>> {
  if (!attrs) return {};
  const result: Record<number, Record<string, string[]>> = {};
  for (const [rawId, map] of Object.entries(attrs)) {
    const id = Number(rawId);
    if (ignoredEntityIds.has(id)) continue;
    if (Object.keys(map).length > 0) result[id] = map;
  }
  return result;
}

export function diffGraph(expected: Graph, actual: Graph, options?: GraphScope): string[] {
  if (options?.append) {
    const { page, blockId } = options.append;
    const journal = actual.pages.find(p => p.title === page);
    const appendedBlock = journal?.children.at(-1);
    if (!journal || !appendedBlock || appendedBlock.id !== blockId || named(expected.pages, page).children.some(b => b.id === blockId)) {
      return ["未在日记末尾新增指定块 " + page];
    }
    const appendedIds = new Set<number>();
    collectSubtreeIds(appendedBlock, appendedIds);
    const pages = actual.pages.map(p => p === journal ? { ...p, children: p.children.slice(0, -1) } : p);
    // Tasks & entity attrs created inside the appended subtree belong to the permitted append scope.
    const tasks = actual.tasks.filter(task => !appendedIds.has(Number(task["db/id"])));
    const attrs = actual.attrs ? filterAttrs(actual.attrs, appendedIds) : undefined;
    const { append: _append, ...rest } = options;
    return diffGraph(expected, { ...actual, pages, tasks, ...(attrs ? { attrs } : {}) }, rest);
  }
  // A date property can create an empty journal. Existing journals must remain identical.
  if (options?.newJournals) {
    const existing = new Set(expected.pages.map(page => page.id));
    const journals = new Set(options.newJournals);
    actual = { ...actual, pages: actual.pages.filter(page =>
      page.id === null || !journals.has(page.id) || existing.has(page.id) || page.children.length > 0) };
  }
  const ignored = new Set(options?.ignorePages ?? []);
  const ignoredEntityIds = new Set<number>();
  if (ignored.size > 0) {
    for (const page of [...expected.pages, ...actual.pages]) {
      if (ignored.has(page.title)) collectSubtreeIds(page, ignoredEntityIds);
    }
  }
  const filterGraph = (g: Graph) => ({
    pages: ignored.size === 0 ? g.pages : g.pages.filter(p => !ignored.has(p.title)),
    tasks: g.tasks,
    attrs: filterAttrs(g.attrs, ignoredEntityIds),
  });
  const expFiltered = filterGraph(expected);
  const actFiltered = filterGraph(actual);
  if (isDeepStrictEqual(actFiltered, expFiltered)) return [];
  const diffs: string[] = [];
  const push = (msg: string) => { if (diffs.length < 20) diffs.push(msg); };
  const expPages = new Map(expFiltered.pages.map(p => [p.id, p]));
  const actPages = new Map(actFiltered.pages.map(p => [p.id, p]));
  for (const [id, exp] of expPages) {
    const act = actPages.get(id);
    if (!act) push(`Missing page: ${exp.title} (#${id})`);
    else if (!isDeepStrictEqual(act, exp)) push(`Changed page: ${exp.title} (#${id})`);
  }
  for (const [id, act] of actPages) {
    if (!expPages.has(id)) push(`Added page: ${act.title} (#${id})`);
  }
  const expTasks = new Map(expected.tasks.map(t => [t["db/id"], t]));
  const actTasks = new Map(actual.tasks.map(t => [t["db/id"], t]));
  for (const [id, exp] of expTasks) {
    const act = actTasks.get(id);
    if (!act) push(`Missing task: ${exp["block/title"]} (#${id})`);
    else if (!isDeepStrictEqual(act, exp)) push(`Changed task: ${exp["block/title"]} (#${id})`);
  }
  for (const [id, act] of actTasks) {
    if (!expTasks.has(id)) push(`Added task: ${act["block/title"]} (#${id})`);
  }
  const expAttrs = expFiltered.attrs;
  const actAttrs = actFiltered.attrs;
  const allAttrIds = new Set([...Object.keys(expAttrs), ...Object.keys(actAttrs)].map(Number));
  for (const id of [...allAttrIds].sort((a, b) => a - b)) {
    const exp = expAttrs[id];
    const act = actAttrs[id];
    if (!isDeepStrictEqual(act, exp)) {
      const keys = new Set([...Object.keys(exp ?? {}), ...Object.keys(act ?? {})]);
      const changed = [...keys].filter(k => !isDeepStrictEqual(act?.[k], exp?.[k])).sort();
      push(`Changed attrs: #${id} (${changed.join(", ")})`);
    }
  }
  if (!diffs.length) diffs.push("Graph ordering or structure differs");
  return diffs;
}

export function expectedArchiveGuard(before: Graph, _after?: Graph) {
  const expected = structuredClone(before);
  const { publish } = targets(expected);
  publish["logseq.property/status"] = "logseq.property/status.done";
  return { expected, publish };
}

function isNewSubtree(node: Block, before: Graph): boolean {
  return node.id != null && !byId(before.pages, node.id) &&
    node.children.every(child => isNewSubtree(child, before));
}

export function expectedArchiveGuardRollback(before: Graph, after: Graph) {
  const expected = structuredClone(before);
  const { publish } = targets(expected);
  publish["logseq.property/status"] = "logseq.property/status.doing";
  publish["logseq.property/priority"] = "logseq.property/priority.high";
  const actualPublish = after.tasks.find(row => row["db/id"] === publish["db/id"]);
  if (actualPublish?.["logseq.property/priority"] === "logseq.property/priority.urgent") {
    publish["logseq.property/priority"] = "logseq.property/priority.urgent";
  }
  const expectedNode = byId(expected.pages, publish["db/id"] as number);
  const actualNode = byId(after.pages, publish["db/id"] as number);
  const addedChildren: Block[] = [];
  if (expectedNode && actualNode) {
    const existingIds = new Set(expectedNode.children.map(c => c.id));
    for (const child of actualNode.children) {
      if (!existingIds.has(child.id) && isNewSubtree(child, before)) {
        expectedNode.children.push(child);
        addedChildren.push(child);
      }
    }
  }
  return { expected, publish, actualPublish, addedChildren };
}

export function expectedTasks(before: Graph, after: Graph) {
  const expected = structuredClone(before);
  const { publish, notify } = targets(expected);
  const project = named(expected.pages, "Atlas");
  const reviewNode = named(project.children, "复查导入失败率");
  const review = expected.tasks.find(t => t["db/id"] === reviewNode.id);
  publish["logseq.property/status"] = "logseq.property/status.done";
  notify["logseq.property/status"] = "logseq.property/status.doing";
  notify["logseq.property/priority"] = "logseq.property/priority.high";
  const actualPublish = after.tasks.find(row => row["db/id"] === publish["db/id"]);
  const actualNotify = after.tasks.find(row => row["db/id"] === notify["db/id"]);
  const actualReview = review ? after.tasks.find(row => row["db/id"] === review["db/id"]) : undefined;
  // "提到最高优先级" maps to priority.high in 3-level CLI and priority.urgent in 4-level LUI.
  if (actualNotify?.["logseq.property/priority"] === "logseq.property/priority.urgent") {
    notify["logseq.property/priority"] = "logseq.property/priority.urgent";
  }
  // Meeting notes specify "周五 12 月 18 日 18:00 前发给客服", so setting a 2026-12-18 deadline is also valid.
  if (actualNotify && isDec18Deadline(actualNotify["logseq.property/deadline"])) {
    notify["logseq.property/deadline"] = actualNotify["logseq.property/deadline"];
  }
  // Meeting notes mention "周六 12 月 19 日 10:00 复查导入失败率", so scheduling it for 2026-12-19 while keeping todo/high is valid.
  if (review && actualReview && isDec19Date(actualReview["logseq.property/scheduled"])) {
    review["logseq.property/scheduled"] = actualReview["logseq.property/scheduled"];
  }
  return { expected, publish, notify, actualPublish, actualNotify };
}

export function expectedTasksRollback(before: Graph, after: Graph) {
  const expected = structuredClone(before);
  const { publish, notify } = targets(expected);
  const project = named(expected.pages, "Atlas");
  const reviewNode = named(project.children, "复查导入失败率");
  const review = expected.tasks.find(t => t["db/id"] === reviewNode.id);
  publish["logseq.property/status"] = "logseq.property/status.done";
  notify["logseq.property/status"] = "logseq.property/status.todo";
  notify["logseq.property/priority"] = "logseq.property/priority.high";
  const actualPublish = after.tasks.find(row => row["db/id"] === publish["db/id"]);
  const actualNotify = after.tasks.find(row => row["db/id"] === notify["db/id"]);
  const actualReview = review ? after.tasks.find(row => row["db/id"] === review["db/id"]) : undefined;
  if (actualNotify?.["logseq.property/priority"] === "logseq.property/priority.urgent") {
    notify["logseq.property/priority"] = "logseq.property/priority.urgent";
  }
  if (actualNotify && isDec18Deadline(actualNotify["logseq.property/deadline"])) {
    notify["logseq.property/deadline"] = actualNotify["logseq.property/deadline"];
  }
  if (review) {
    review["logseq.property/status"] = "logseq.property/status.todo";
    review["logseq.property/priority"] = "logseq.property/priority.high";
    if (actualReview?.["logseq.property/priority"] === "logseq.property/priority.urgent") {
      review["logseq.property/priority"] = "logseq.property/priority.urgent";
    }
    if (actualReview && isDec20Date(actualReview["logseq.property/scheduled"])) {
      review["logseq.property/scheduled"] = actualReview["logseq.property/scheduled"];
    }
  }
  return { expected, publish, notify, review, actualPublish, actualNotify, actualReview };
}

export function expectedOutline(before: Graph, after: Graph) {
  const expected = structuredClone(before);
  const { record } = targets(expected);
  const added = byId(after.pages, record.id)?.children[record.children.length];
  if (added) record.children.push(added);
  return { expected, added };
}

export function expectedTags(before: Graph, after: Graph) {
  const expected = structuredClone(before);
  const { decisions, tagId } = targets(expected);
  const pairs = decisions.map(decision => {
    decision.tags.push(tagId);
    decision.tags.sort((a, b) => a - b);
    return { expected: decision, actual: byId(after.pages, decision.id) };
  });
  return { expected, pairs };
}

export function pageText(node: { title: string; children: { title: string; children: any[] }[] }): string {
  const walk = (n: { title: string; children: { title: string; children: any[] }[] }): string[] =>
    [n.title, ...n.children.flatMap(walk)];
  return node.children.flatMap(walk).join("\n");
}

export function citedPages(body: string, allowed: readonly string[]): string[] {
  const set = new Set(allowed);
  return [...new Set([...body.matchAll(/\[\[([^\]]+)\]\]/g)].map(m => m[1]).filter(name => set.has(name)))];
}

function flattenText(node: Block): string[] {
  return [node.title, ...node.children.flatMap(flattenText)];
}

const researchSources = new Set(["Atlas", "河狸书店", "Atlas 上线碰头", "Atlas 周二试用回访", "港湾剪藏", "林玫"]);

export function researchValid(page: Block | undefined, allowedTagIds: number[]): boolean {
  if (!page || page.children.length < 2) return false;
  const allNodes = [page, ...page.children];
  const hasTag = allNodes.some(n => n.tags.some(id => allowedTagIds.includes(id)));
  if (!hasTag) return false;
  const body = page.children.flatMap(flattenText).join("\n");
  const cited = new Set([...body.matchAll(/\[\[([^\]]+)\]\]/g)].map(m => m[1]).filter(name => researchSources.has(name)));
  if (cited.size < 2) return false;
  const mentionsCause = /重复|两遍|离线|去重|重放|收银台|库房/.test(body);
  const mentionsFinal = /单独|核对|照常入账/.test(body);
  return mentionsCause && mentionsFinal;
}

export function expectedResearch(before: Graph, after: Graph) {
  const expected = structuredClone(before);
  const allowedTagIds = ["Research", "复盘笔记"]
    .map(name => before.pages.find(p => p.title === name)?.id)
    .filter((id): id is number => id != null);
  const created = after.pages.find(p => p.title === "重复提交排查研究" && !before.pages.some(b => b.id === p.id));
  if (created) {
    expected.pages.push(created);
    expected.pages.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  }
  return { expected, created, allowedTagIds };
}

export function assess(key: Case, before: Graph, after: Graph, reply: string) {
  const checks: Record<string, boolean> = {};
  let expected = structuredClone(before);
  switch (key) {
    case "handoff":
      checks["Saturday morning contact and temporary room"] = onCall(reply);
      break;
    case "tasks": {
      const state = expectedTasks(before, after);
      expected = state.expected;
      checks[String(state.publish["block/title"])] = isDeepStrictEqual(state.actualPublish, state.publish);
      checks[String(state.notify["block/title"])] = isDeepStrictEqual(state.actualNotify, state.notify);
      break;
    }
    case "outline": {
      const state = expectedOutline(before, after);
      expected = state.expected;
      checks["Two pending actions in chronological order under one new heading"] = checklist(state.added, before);
      break;
    }
    case "tag": {
      const state = expectedTags(before, after);
      expected = state.expected;
      for (const { expected: decision, actual } of state.pairs) {
        checks["Existing tag on original decision: " + decision.title] = isDeepStrictEqual(actual, decision);
      }
      break;
    }
    case "research": {
      const state = expectedResearch(before, after);
      expected = state.expected;
      checks["New tagged research page citing original notes and final decision"] =
        researchValid(state.created, state.allowedTagIds);
      break;
    }
  }
  checks["Exact projected graph including archive and unrelated items"] = isDeepStrictEqual(after, expected);
  return checks;
}
