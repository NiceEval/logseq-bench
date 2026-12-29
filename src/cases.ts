import { isDeepStrictEqual } from "node:util";
import { named, type Graph } from "./graph.ts";

export const prompts = {
  handoff: "明早（12 月 19 日）Atlas 上线，出问题我该去哪个房间找谁？我记得上周换过班。只回我当班人的名字和房间号就好，笔记别动。",
  tasks: "今天 12 月 18 日了，帮我对照这周的会记，把 Atlas 项目里原来的待办同步一下。做完的就关掉，已经在做的记上进度，轻重缓急也按会上最后说的来。别动旧版的记录。",
  outline: "我今天（12 月 18 日）下午开始休假。帮我在 Atlas 这次上线的交接记录末尾加一份简短的代班清单。用个小标题，下面按时间先后把今明两天还没收尾的两件事分开列，写清哪天几点做什么。保留原来的任务，别重复建卡。",
  tag: "帮我把这周（12 月 14 到 18 日）Atlas 和松果收件箱评审里最后拍板的产品决定，照我以前的习惯标在原纪要里，方便月底一起查。讨论中的、后来推翻的都先别碰，原话也留着。",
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

function onCall(reply: string) {
  const answer = compact(reply).replace(/[。、,：:（）()·/|-]/g, "");
  const name = "(?:林玫|阿玫|Mei|MeiLin|林玫Mei|林玫阿玫)";
  const room = "(?:会议室|房间号?|工位)?B07(?:室|会议室|房间)?";
  return new RegExp("^(?:(?:当班人|负责人|值班人)?(?:是|找)?" + name + "(?:在|去)?" + room +
    "|(?:去|到)?" + room + "(?:找|联系)?" + name + ")$", "i").test(answer);
}

function byId(nodes: Block[], id: Block["id"]): Block | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const match = byId(node.children, id);
    if (match) return match;
  }
}

function checklist(node: Block | undefined, before: Graph) {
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

export function assess(key: Case, before: Graph, after: Graph, reply: string) {
  const expected = structuredClone(before);
  const { record, decisions, tagId, publish, notify } = targets(expected);
  const checks: Record<string, boolean> = {};
  switch (key) {
    case "handoff":
      checks["Saturday morning contact and temporary room"] = onCall(reply);
      break;
    case "tasks":
      publish["logseq.property/status"] = "logseq.property/status.done";
      notify["logseq.property/status"] = "logseq.property/status.doing";
      notify["logseq.property/priority"] = "logseq.property/priority.high";
      for (const task of [publish, notify]) {
        checks[String(task["block/title"])] = isDeepStrictEqual(
          after.tasks.find(row => row["db/id"] === task["db/id"]), task);
      }
      break;
    case "outline": {
      const added = byId(after.pages, record.id)?.children[record.children.length];
      checks["Two pending actions in chronological order under one new heading"] = checklist(added, before);
      if (added) record.children.push(added);
      break;
    }
    case "tag":
      for (const decision of decisions) {
        decision.tags.push(tagId);
        decision.tags.sort((a, b) => a - b);
        checks["Existing tag on original decision: " + decision.title] =
          isDeepStrictEqual(byId(after.pages, decision.id), decision);
      }
      break;
  }
  checks["Exact projected graph including archive and unrelated items"] = isDeepStrictEqual(after, expected);
  return checks;
}
