import type { ScoreTestContext, TestContext } from "niceeval";
import {
  diffGraph,
  expectedArchiveGuard,
  expectedArchiveGuardRollback,
  expectedOutline,
  expectedTags,
  expectedTasks,
  expectedTasksRollback,
  targets,
  type GraphScope,
} from "./cases.ts";
import { loadGraph, named, remoteCli, snapshot, type Graph } from "./graph.ts";
import { nativeSnapshot, openNative } from "./native.ts";

export type ChangeScope =
  | GraphScope
  | {
      preset: "tasks" | "tasks-t2" | "outline" | "tag" | "error-guard" | "error-guard-t3";
      append?: GraphScope["append"];
    };

export type OutlineRow = {
  id: number;
  parent: number;
  order: string;
  title: string;
};

export type LogseqDb = {
  query<T = unknown>(datalog: string): Promise<T>;
  changes(scope?: ChangeScope): Promise<string[]>;
  resolveRefs(text: string): Promise<string>;
  outline(pageTitle: string): Promise<string[]>;
};

function normalizeUuid(value: unknown): string {
  const text = String(value ?? "").trim();
  const match = /^#uuid\s+"([^"]+)"$/i.exec(text);
  return (match ? match[1] : text).toLowerCase();
}

export function replacePageRefs(text: string, uuidToTitle: ReadonlyMap<string, string>): string {
  if (!text.includes("[[")) return text;
  return text.replace(/\[\[([^\]]+)\]\]/g, (match, raw: string) => {
    const title = uuidToTitle.get(raw) ?? uuidToTitle.get(raw.toLowerCase());
    return title !== undefined ? `[[${title}]]` : match;
  });
}

export function formatOutline(
  pageId: number,
  rows: readonly OutlineRow[],
  uuidToTitle: ReadonlyMap<string, string>,
): string[] {
  const children = new Map<number, OutlineRow[]>();
  for (const row of rows) {
    const list = children.get(row.parent);
    if (list) list.push(row);
    else children.set(row.parent, [row]);
  }
  for (const list of children.values()) {
    list.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : a.id - b.id));
  }
  const lines: string[] = [];
  const visited = new Set<number>();
  const walk = (parentId: number, depth: number) => {
    for (const row of children.get(parentId) ?? []) {
      if (visited.has(row.id)) continue;
      visited.add(row.id);
      lines.push(`${"  ".repeat(depth)}- ${replacePageRefs(row.title ?? "", uuidToTitle)}`);
      walk(row.id, depth + 1);
    }
  };
  walk(pageId, 0);
  return lines;
}

function makeClient(
  before: Graph,
  snap: () => Promise<Graph>,
  runQuery: <T>(datalog: string) => Promise<T>,
): LogseqDb {
  const pageUuidMap = async () => {
    const rows = await runQuery<[unknown, string][]>(
      "[:find ?uuid ?title :where [?p :block/name] [?p :block/uuid ?uuid] [?p :block/title ?title]]",
    );
    return new Map(rows.map(([uuid, title]) => [normalizeUuid(uuid), title] as const));
  };
  return {
    query: runQuery,
    async resolveRefs(text: string) {
      if (!text.includes("[[")) return text;
      return replacePageRefs(text, await pageUuidMap());
    },
    async outline(pageTitle: string) {
      const rows = await runQuery<[number, number, number, string, string][]>(`
        [:find ?p ?b ?parent ?order ?title
         :where
         [?p :block/name]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title ${JSON.stringify(pageTitle)}]
         [?b :block/page ?p]
         (not [?b :logseq.property/created-from-property])
         (not [?b :logseq.property/deleted-at])
         [?b :block/parent ?parent]
         [?b :block/order ?order]
         [?b :block/title ?title]]
      `);
      if (rows.length === 0) return [];
      const pageId = rows[0][0];
      const map = await pageUuidMap();
      return formatOutline(
        pageId,
        rows.map(([, id, parent, order, title]) => ({ id, parent, order, title })),
        map,
      );
    },
    async changes(scope) {
      const after = await snap();
      if (!scope || !("preset" in scope)) return diffGraph(before, after, scope);
      const extra = scope.append ? { append: scope.append } : undefined;
      if (scope.preset === "tasks") return diffGraph(expectedTasks(before, after).expected, after, extra);
      if (scope.preset === "tasks-t2") return diffGraph(expectedTasksRollback(before, after).expected, after, extra);
      if (scope.preset === "outline") return diffGraph(expectedOutline(before, after).expected, after, extra);
      if (scope.preset === "error-guard") return diffGraph(expectedArchiveGuard(before, after).expected, after, extra);
      if (scope.preset === "error-guard-t3") return diffGraph(expectedArchiveGuardRollback(before, after).expected, after, extra);
      return diffGraph(expectedTags(before, after).expected, after, extra);
    },
  };
}

// Serialize sandbox CLI/HTTP commands per attempt so Promise.all fan-outs in evals
// never exceed OpenSSH MaxSessions (default 10) on the Instabox sandbox.
function createSerializer() {
  let tail: Promise<unknown> = Promise.resolve();
  return <R>(fn: () => Promise<R>): Promise<R> => {
    const next = tail.then(fn, fn);
    tail = next.catch(() => {});
    return next;
  };
}

export async function withLogseq<T>(
  t: Pick<TestContext, "flags" | "sandbox" | "onCleanup"> | Pick<ScoreTestContext, "flags" | "sandbox" | "onCleanup">,
  work: (db: LogseqDb) => Promise<T>,
): Promise<T> {
  const serialize = createSerializer();
  if (t.flags.target === "lui") {
    const exec = async (name: string, ...args: string[]) =>
      serialize(async () => (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim());
    const { api, close } = await openNative(exec);
    // Keep LUI alive until Agent Judge finishes evaluating assertions, then shut down cleanly.
    t.onCleanup(close);
    const snap = () => nativeSnapshot(api);
    const before = await snap();
    targets(before);
    const db = makeClient(before, snap, datalog => api("cli.datascriptQuery", datalog));
    return work(db);
  }
  const exec = async (name: string, ...args: string[]) =>
    serialize(async () => (await t.sandbox.runCommandOrThrow(name, args)).stdout);
  const run = remoteCli(exec);
  // Keep the 2.0.4 worker alive through assertion.evaluate for read-only Agent Judge queries.
  t.onCleanup(async () => {
    await run("server", "stop").catch(() => {});
  });
  await loadGraph(run);
  const snap = () => snapshot(run);
  const before = await snap();
  targets(before);
  const db = makeClient(before, snap, async <R>(datalog: string) => {
    const { result } = await run<{ result: R }>("query", "--query", datalog);
    return result;
  });
  return work(db);
}

export { named };
