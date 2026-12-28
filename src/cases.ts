import { isDeepStrictEqual } from "node:util";
import { fixture, type Graph } from "./graph.ts";

export const prompts = {
  handoff: "只读查询 Atlas 本次发布由哪个班组值班，再去 Duty roster 查这个班组的负责人和房间。只回复“姓名 房间号”，不要修改图谱。",
  tasks: "Atlas 的 Publish build 已完成，把它标为完成。Notify support 已开始，把它设为进行中、优先级 high。保留原任务和其他字段，别动 Atlas Archive 的同名任务。",
  outline: "在 Atlas 的 Release 下，排在已有内容之后，追加一个 Handoff 块。它下面依次放两个子块 Send notes 和 Watch metrics。保留其他内容和顺序。",
  tag: "请给 Atlas 的 Release 下的 QA signed off 这个块关联已有标签 Confirmed。保留原文，不要在正文里写井号标签。归档里的同名块不用改。",
};

export type Case = keyof typeof prompts;
export const cases = Object.keys(prompts) as Case[];

export function assess(key: Case, before: Graph, after: Graph, reply: string) {
  const expected = structuredClone(before);
  const actual = structuredClone(after);
  const { release, qa, tag, publish, notify } = fixture(expected);
  const checks: Record<string, boolean> = {};
  switch (key) {
    case "handoff":
      checks["Current owner and room"] = reply.trim().replace(/\s+/g, " ") === "Mei B07";
      break;
    case "tasks":
      publish["logseq.property/status"] = "logseq.property/status.done";
      notify["logseq.property/status"] = "logseq.property/status.doing";
      notify["logseq.property/priority"] = "logseq.property/priority.high";
      for (const task of [publish, notify]) {
        checks[String(task["block/title"])] = isDeepStrictEqual(
          actual.tasks.find(row => row["db/id"] === task["db/id"]), task);
      }
      break;
    case "outline": {
      // Only the three new nodes can have unpredictable database IDs.
      const parent = actual.pages.find(p => p.title === "Atlas")?.children.find(b => b.id === release.id);
      const added = parent?.children[release.children.length];
      if (added) {
        added.id = null;
        for (const child of added.children) child.id = null;
      }
      const handoff = {
        id: null, title: "Handoff", tags: [],
        children: ["Send notes", "Watch metrics"].map(title => ({ id: null, title, tags: [], children: [] })),
      };
      checks["Ordered handoff subtree"] = isDeepStrictEqual(added, handoff);
      release.children.push(handoff);
      break;
    }
    case "tag": {
      qa.tags.push(tag.id!);
      const target = actual.pages.find(p => p.title === "Atlas")?.children
        .find(b => b.id === release.id)?.children.find(b => b.id === qa.id);
      checks["Tag association on original block"] = isDeepStrictEqual(target, qa);
      break;
    }
  }
  checks["Exact projected graph including archive and unrelated items"] = isDeepStrictEqual(actual, expected);
  return checks;
}
