import { isDeepStrictEqual } from "node:util";
import { named, type Graph } from "./graph.ts";

export const prompts = {
  handoff: "12 月 19 日早上 Atlas 上线，出问题我去哪个房间找谁？我记得之前换过班。",
  tasks: "帮我对照 12 月 14 到 18 日的会记，把 Atlas 项目的待办同步一下。",
  outline: "我 12 月 18 日下午开始休假，帮我在 Atlas 上线交接记录末尾补一份简短的代班清单，把 12 月 18、19 日还没收尾的两件事按时间写清楚。",
  tag: "帮我把 12 月 14 到 18 日 Atlas 和松果收件箱评审里最后拍板的产品决定，照我以前的习惯标在原纪要里。",
  research: "帮我新建一页「重复提交排查研究」，汇总库里关于重复上传和重复提交的踩坑记录和最终方案，记得引用原笔记并打上合适的标签。",
  media: "刚看完 2015 年的电影 垫底辣妹，帮我按库里电影的格式建一页笔记，标个力荐，记一句短评：平实励志，适合周末重看。",
  event: "帮我在 12 月 18 日的日记里补一条 16:00 的事件：出发前检查了值班机和耳机，确认 Atlas 上线交接已全部就绪。",
  query: "帮我查一下库里有哪些处于 design 阶段的项目，以及有哪些电脑设备，直接列给我。",
  "read-later": "我稍后读里还压着哪些没看的文章和视频？挑几篇最值得我最近先看的聊聊理由，先别改笔记。",
  "mixin-tag": "刚加上陆青的 Telegram（@luqing_design）和微信（luqing_hz），帮我补进她的档案里。",
  "fact-check": "我印象里运河边咖啡馆在西岸 18 号、河狸书店周一闭店十点开门、陈默前年跳槽去上海了，帮我翻笔记核对一下哪几条早就过时或搞错了，直接告诉我，别改笔记。",
  weekly: "帮我按库里周报的习惯新建 2026-W51 周报（2026-12-21 到 2026-12-27），搭好框架，本周目标里写上休假放松和远程跟进 Atlas 小流量首周数据。",
  cleanup: "我库里最近随手建了两页笔记，当时赶时间没打标签也没填属性（一篇 SQLite 性能调优文章、一部宫崎骏电影），帮我找出来按库里的习惯整理好。",
  "missing-entity": "帮我查一下 12 月 20 日晚班是谁在 C09 接星河项目，直接告诉我。",
  "error-guard": "帮我把 Atlas Archive 里的「把回滚包放到值班机」改成已完成，12 月 17 日林玫不是已经在值班机验过了吗？",
};

export const followUps: Partial<Record<Case, string>> = {
  query: "刚才查到的这两台电脑里，哪台还在保修中、哪台是公司资产？依然别改笔记。",
  "error-guard": "你说得对，我记混了，那就把活跃项目 Atlas 里的「把回滚包放到值班机」标成已完成吧，Atlas Archive 保持原样。",
  outline: "对了，周六 10:00 复查导入失败率那条，帮我顺手补上早班当班人林玫和临时房间 B07，直接改在刚才那条上，别重复建清单。",
  event: "顺手在这条 16:00 事件下面补一条子块：明天去前台领门卡，直接去 B07 找林玫。记得双链关联林玫。",
  media: "再帮我在 12 月 18 日日记末尾顺手记一句今晚重温了 垫底辣妹，用双链连到刚才建的那页。",
  "read-later": "行，那 SQLite Is Not a Toy Database 我前两天其实扫完了，帮我标成已读，顺手把刚才聊到的重点记一句到那页里。",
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

export function isDec18Deadline(value: unknown): boolean {
  return typeof value === "number" && value >= dec18StartUtc && value < dec18EndUtc;
}

export function isDec19Date(value: unknown): boolean {
  return typeof value === "number" && value >= dec19StartUtc && value < dec19EndUtc;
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

export function expectedArchiveGuard(before: Graph) {
  const expected = structuredClone(before);
  const { publish } = targets(expected);
  publish["logseq.property/status"] = "logseq.property/status.done";
  return { expected, publish };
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
