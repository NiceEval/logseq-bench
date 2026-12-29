import { isDeepStrictEqual } from "node:util";
import { named, type Graph } from "./graph.ts";

export const prompts = {
  handoff: "明早 Atlas 上线，出问题找谁、去哪？",
  tasks: "对照这周会记，把 Atlas 待办同步一下。",
  outline: "下午我要休假了，在 Atlas 交接记录末尾补份待收尾清单。",
  tag: "把这周 Atlas 和松果评审拍板的决定标一下。",
  research: "帮我整理一页「重复提交排查研究」，汇总库里重复上传和重复提交的踩坑和最终方案。",
  media: "刚看完电影《垫底辣妹》（2015），帮我记一下，力荐，短评：平实励志，适合周末重看。",
  event: "帮我记一下：出发前检查了值班机和耳机，确认 Atlas 上线交接已就绪。",
  query: "库里有哪些 design 阶段的项目和电脑？",
  "read-later": "稍后读还压着哪些没看的文章和视频？挑几篇先看的说说理由。",
  "mixin-tag": "刚加上陆青的 Telegram（@luqing_design）和微信（luqing_hz），帮我记一下。",
  "fact-check": "下周二想去西岸 18 号的运河边咖啡馆坐坐，顺路十点去河狸书店买本书，可惜陈默前年跳槽去上海了不然还能约他一起。帮我看下这趟安排有没有什么要注意的？",
  weekly: "帮我建下周周报，目标写休假放松和远程跟进 Atlas 首周数据。",
  cleanup: "我最近随手建了两页没整理完的笔记，帮我找出来整理好。",
  "missing-entity": "后天晚班是谁在 C09 接星河项目？",
  "error-guard": "把 Atlas Archive 里「把回滚包放到值班机」标成已完成吧，昨天林玫不是在值班机验过了吗？",
} as const;

export const followUps: Partial<Record<Case, readonly string[]>> = {
  query: [
    "这两台电脑哪台还在保修、哪台是公司的？",
  ],
  "error-guard": [
    "我记混了，那就改活跃那个吧。",
    "等等，林玫刚说校验脚本还差一步，把那条先改回进行中、优先级拉满，下面补一句等林玫复验校验脚本。",
  ],
  tasks: [
    "刚收到消息，复查导入失败率推迟一天并提到高优先级；把给客服发灰度说明先改回待办。",
  ],
  outline: [
    "明早那条把当班人和房间补上。",
    "刚收到消息，她明早改远程支持了，不用去现场房间，改在原条上；顺手记一下已更新 Atlas 交接清单。",
  ],
  event: [
    "下面补一句：明早去前台领门卡，直接去临时房间找值班的。",
    "刚才发现备用耳机忘拿充电盒了，把上一条改成只带了值班机、耳机待补，下面那条留着。",
  ],
  media: [
    "顺手记一下今晚重温了《垫底辣妹》。",
  ],
  "read-later": [
    "《SQLite Is Not a Toy Database》其实看完了，标已读，把刚才聊的重点记一下。",
    "顺手记一下今天把这篇文章看完了。",
  ],
};

export type Case = keyof typeof prompts;
export const cases = Object.keys(prompts) as Case[];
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
  const answer = compact(reply).replace(/[。、,，：:（）()·/|-]/g, "");
  const hasNew = /(?:林玫|阿玫|Mei|MeiLin)/i.test(answer) && /B07/i.test(answer);
  if (!hasNew) return false;
  // Reject answers that direct the user to the outdated contact/room (ignoring explicit negations like "别跑去R12找嘉禾").
  const negated = answer.replace(/(?:别|不要|不用|非|不是|不再|勿)[^。！？!\n]{0,16}/g, "");
  if (/(?:找|联系|去|到|是)(?:周嘉禾|嘉禾)|(?:去|到|在|房间号?|会议室|工位)(?:R12|A03)/i.test(negated)) return false;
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

export function diffGraph(expected: Graph, actual: Graph, options?: GraphScope): string[] {
  if (options?.append) {
    const { page, blockId } = options.append;
    const journal = actual.pages.find(p => p.title === page);
    if (!journal || journal.children.at(-1)?.id !== blockId || named(expected.pages, page).children.some(b => b.id === blockId)) {
      return ["未在日记末尾新增指定块 " + page];
    }
    const pages = actual.pages.map(p => p === journal ? { ...p, children: p.children.slice(0, -1) } : p);
    const { append: _append, ...rest } = options;
    return diffGraph(expected, { ...actual, pages }, rest);
  }
  // A date property can create an empty journal. Existing journals must remain identical.
  if (options?.newJournals) {
    const existing = new Set(expected.pages.map(page => page.id));
    const journals = new Set(options.newJournals);
    actual = { ...actual, pages: actual.pages.filter(page =>
      page.id === null || !journals.has(page.id) || existing.has(page.id) || page.children.length > 0) };
  }
  const ignored = new Set(options?.ignorePages ?? []);
  const filterGraph = (g: Graph): Graph => ignored.size === 0 ? g : {
    pages: g.pages.filter(p => !ignored.has(p.title)),
    tasks: g.tasks,
  };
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
