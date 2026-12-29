import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { targets } from "./cases.ts";

const repoRoot = existsSync(resolve("niceeval.config.ts")) ? resolve(".") : resolve("..");

export function readGraphFlags() {
  return {
    fixture: "personal-v3",
    asOf: "2026-12-18",
    fixtureDigest: createHash("sha256")
      .update(readFileSync(resolve(repoRoot, "evals/fixtures/bench.sqlite")))
      .digest("hex"),
  };
}

export const graphFlags = readGraphFlags();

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

export async function withCliGraph<T>(
  exec: (name: string, ...args: string[]) => Promise<string>,
  work: (before: Graph, snap: () => Promise<Graph>) => Promise<T>,
) {
  const run = remoteCli(exec);
  return withWorker(run, async () => {
    await loadGraph(run);
    const before = await snapshot(run);
    targets(before);
    return work(before, () => snapshot(run));
  });
}

type Block = {
  id: number | null;
  title: string;
  tags: number[];
  children: Block[];
};

export async function loadGraph(run: Run, path = "/data/home/personal.sqlite") {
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
    title: (row.title ?? "").replace(/\[\[([^\]]+)\]\]/g, (text, key) => names.has(key) ? "[[" + names.get(key) + "]]" : text),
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
