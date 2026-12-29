import type { TestContext } from "niceeval";
import { diffGraph, expectedOutline, expectedTags, expectedTasks, targets } from "./cases.ts";
import { loadGraph, named, remoteCli, snapshot, withWorker, type Graph } from "./graph.ts";
import { nativeSnapshot, withNative } from "./native.ts";

export type NormalizedTask = {
  id: number;
  title: string;
  status: string;
  priority: string | null;
  scheduled: number | null;
  deadline: number | null;
};

export type ResolvedBlock = {
  id: number | null;
  title: string;
  tags: string[];
  children: ResolvedBlock[];
};

export type ChangeScope =
  | { ignorePages?: string[] }
  | { preset: "tasks" | "outline" | "tag" };

export type LogseqDb = {
  query<T = unknown>(datalog: string): Promise<T>;
  page(title: string): Promise<ResolvedBlock | undefined>;
  block(pageTitle: string, ...path: string[]): Promise<ResolvedBlock | undefined>;
  task(pageTitle: string, taskTitle: string): Promise<NormalizedTask | undefined>;
  changes(scope?: ChangeScope): Promise<string[]>;
};

function stripPrefix(value: string | number | null | undefined, prefix: string): string | null {
  if (typeof value !== "string") return null;
  return value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

function resolveTree(graph: Graph): Map<string, ResolvedBlock> {
  const tagNames = new Map<number, string>();
  for (const page of graph.pages) {
    if (page.id != null) tagNames.set(page.id, page.title);
  }
  const convert = (node: Graph["pages"][number]): ResolvedBlock => ({
    id: node.id,
    title: node.title,
    tags: node.tags.map(id => tagNames.get(id) ?? String(id)),
    children: node.children.map(convert),
  });
  return new Map(graph.pages.map(p => [p.title, convert(p)]));
}

function makeClient(
  before: Graph,
  snap: () => Promise<Graph>,
  runQuery: <T>(datalog: string) => Promise<T>,
): LogseqDb {
  return {
    query: runQuery,
    async page(title) {
      return resolveTree(await snap()).get(title);
    },
    async block(pageTitle, ...path) {
      let current = resolveTree(await snap()).get(pageTitle);
      for (const segment of path) {
        if (!current) return undefined;
        current = current.children.find(child => child.title === segment);
      }
      return current;
    },
    async task(pageTitle, taskTitle) {
      const graph = await snap();
      const page = graph.pages.find(p => p.title === pageTitle);
      if (!page) return undefined;
      const node = page.children.find(c => c.title === taskTitle);
      if (!node || node.id == null) return undefined;
      const row = graph.tasks.find(t => t["db/id"] === node.id);
      if (!row) return undefined;
      return {
        id: node.id,
        title: String(row["block/title"]),
        status: stripPrefix(row["logseq.property/status"], "logseq.property/status.") ?? "",
        priority: stripPrefix(row["logseq.property/priority"], "logseq.property/priority."),
        scheduled: typeof row["logseq.property/scheduled"] === "number" ? row["logseq.property/scheduled"] : null,
        deadline: typeof row["logseq.property/deadline"] === "number" ? row["logseq.property/deadline"] : null,
      };
    },
    async changes(scope) {
      const after = await snap();
      if (scope && "preset" in scope) {
        if (scope.preset === "tasks") return diffGraph(expectedTasks(before, after).expected, after);
        if (scope.preset === "outline") return diffGraph(expectedOutline(before, after).expected, after);
        if (scope.preset === "tag") return diffGraph(expectedTags(before, after).expected, after);
      }
      return diffGraph(before, after, scope && "ignorePages" in scope ? scope : undefined);
    },
  };
}

export async function withLogseq<T>(
  t: Pick<TestContext, "flags" | "sandbox">,
  work: (db: LogseqDb) => Promise<T>,
): Promise<T> {
  if (t.flags.target === "lui") {
    const exec = async (name: string, ...args: string[]) =>
      (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
    return withNative(exec, async api => {
      const snap = () => nativeSnapshot(api);
      const before = await snap();
      targets(before);
      const db = makeClient(before, snap, datalog => api("cli.datascriptQuery", datalog));
      return work(db);
    });
  }
  const exec = async (name: string, ...args: string[]) =>
    (await t.sandbox.runCommandOrThrow(name, args)).stdout;
  const run = remoteCli(exec);
  return withWorker(run, async () => {
    await loadGraph(run);
    const snap = () => snapshot(run);
    const before = await snap();
    targets(before);
    const db = makeClient(before, snap, async <R>(datalog: string) => {
      const { result } = await run<{ result: R }>("query", "--query", datalog);
      return result;
    });
    return work(db);
  });
}

export { named };
