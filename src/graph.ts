import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { atlas } from "../evals/fixtures/vault.ts";
import type { Note } from "../evals/fixtures/schema.ts";

export const graphFlags = {
  fixture: atlas.id,
  asOf: atlas.asOf,
  fixtureDigest: createHash("sha256").update(JSON.stringify(atlas)).digest("hex"),
};

// Only CLI data crosses the boundary. Neither the expected state nor the
// reference actions are copied into the agent's filesystem.
export type Run = <T = unknown>(...args: string[]) => Promise<T>;

export function command(execute: (...args: string[]) => Promise<string>): Run {
  return async (...args) => {
    const stdout = await execute(...args);
    const result = JSON.parse(stdout);
    if (result.status !== "ok" || result.data == null) throw new Error(stdout);
    return result.data;
  };
}

// The projected graph can be several megabytes. Compress JSON before SSH.
export function remoteCli(exec: (name: string, ...args: string[]) => Promise<string>): Run {
  return command(async (...args) => {
    const options = [...args, "--graph", "Bench", "--root-dir", "/tmp/logseq-bench", "--output", "json"];
    if (!["query", "list"].includes(args[0])) return exec("logseq", ...options);
    const payload = await exec("bash", "-o", "pipefail", "-c",
      'logseq "$@" | gzip -1 | base64 -w 0', "snapshot", ...options);
    return gunzipSync(Buffer.from(payload, "base64")).toString("utf8");
  });
}

// When startup fails, "server not found" must not hide the original CLI error.
export async function withWorker<T>(run: Run, work: () => Promise<T>) {
  let result: T;
  try {
    result = await work();
  } catch (error) {
    await run("server", "stop").catch(() => {});
    throw error;
  }
  await run("server", "stop");
  return result;
}

type Block = {
  id: number | null;
  title: string;
  tags: number[];
  children: Block[];
};

export async function loadGraph(run: Run, path = "/tmp/personal.sqlite") {
  await run("graph", "import", "--type", "sqlite", "--input", path, "--timeout-ms", "120000");
}

export function dayTitle(day: number): string {
  return String(day).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
}

type TreeNode = {
  id: number; title: string; order: string; uuid: string; journal?: number;
  parent?: { id: number }; tags?: { id: number }[];
};

// The two serializers use different keys for the same DataScript attributes.
export function pageTrees(roots: TreeNode[], rows: TreeNode[]): Block[] {
  for (const root of roots) if (root.journal) root.title = dayTitle(root.journal);
  const names = new Map(roots.map(r => [r.uuid, r.title]));
  const children = new Map<number, TreeNode[]>();
  for (const row of rows) {
    const parent = row.parent?.id;
    if (parent == null) throw new Error("Missing parent for block " + row.id);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(row);
  }
  const block = (row: TreeNode): Block => ({
    id: row.id,
    title: row.title.replace(/\[\[([^\]]+)\]\]/g, (text, key) => names.has(key) ? "[[" + names.get(key) + "]]" : text),
    tags: (row.tags ?? []).map(t => t.id).sort((a, b) => a - b),
    children: (children.get(row.id) ?? [])
      .sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : a.id - b.id).map(block),
  });
  return roots.sort((a, b) => a.id - b.id).map(block);
}

type Row = {
  "db/id": number; "block/title": string; "block/order": string; "block/uuid": string; "block/journal-day"?: number;
  "block/parent"?: { "db/id": number }; "block/tags"?: { "db/id": number }[];
};

export async function snapshot(run: Run) {
  const query = async (where: string) => {
    const { result } = await run<{ result: [Row][] }>("query", "--query",
      `[:find (pull ?e [:db/id :block/title :block/uuid :block/journal-day :block/order :block/parent :block/tags])
        :where [?p :block/name] (not [?p :logseq.property/built-in? true]) ${where}]`);
    return result.map(([r]) => ({
      journal: r["block/journal-day"], id: r["db/id"], title: r["block/title"], uuid: r["block/uuid"], order: r["block/order"],
      parent: r["block/parent"] && { id: r["block/parent"]["db/id"] },
      tags: r["block/tags"]?.map(t => ({ id: t["db/id"] })),
    }));
  };
  const roots = await query("[(identity ?p) ?e]");
  const rows = await query("[?e :block/page ?p]");
  const pages = pageTrees(roots, rows);
  type Task = Record<string, string | number | null>;
  const { items: tasks } = await run<{ items: Task[] }>(
    "list", "task", "--fields", "id,title,status,priority,scheduled,deadline",
    "--sort", "id", "--limit", "10000");
  return { pages, tasks };
}

export type Graph = Awaited<ReturnType<typeof snapshot>>;

export function named(nodes: Block[], title: string) {
  const matches = nodes.filter(node => node.title === title);
  if (matches.length !== 1) throw new Error("Ambiguous or missing fixture node: " + title);
  return matches[0];
}

export function fixture(graph: Graph) {
  const tags = new Map(atlas.tags.map(tag => [tag, named(graph.pages, tag).id!]));
  const tasks = new Map(graph.tasks.map(t => [t["db/id"], t]));
  let count = 0;
  function compare(expected: Note[], actual: Block[], page: string) {
    if (expected.length !== actual.length) throw new Error("Initial block count differs in " + page);
    expected.forEach((item, index) => {
      const node = actual[index];
      if (item.title !== node.title) throw new Error("Initial title differs in " + page + ": " + node.title);
      if (!("status" in item)) {
        const expectedTags = (item.tags ?? []).map(t => tags.get(t)).sort((a, b) => a! - b!);
        if (expectedTags.length !== node.tags.length || expectedTags.some((id, i) => id !== node.tags[i])) {
          throw new Error("Initial tags differ in " + page + ": " + node.title);
        }
      }
      compare(item.children ?? [], node.children, page);
    });
  }
  for (const page of atlas.pages) {
    const root = named(graph.pages, page.title);
    compare([...page.outline, ...page.tasks], root.children, page.title);
    for (const [i, expected] of page.tasks.entries()) {
      const row = tasks.get(root.children[page.outline.length + i].id);
      if (row?.["logseq.property/status"] !== "logseq.property/status." + expected.status ||
          row["logseq.property/priority"] !== "logseq.property/priority." + expected.priority ||
          row["logseq.property/deadline"] !== (expected.deadline ? Date.parse(expected.deadline + "T00:00:00Z") : null)) {
        throw new Error("Invalid initial task in " + page.title + ": " + expected.title);
      }
      count++;
    }
  }
  if (count !== graph.tasks.length) throw new Error("Unexpected initial tasks");
}
