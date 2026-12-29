import type { ScoreTestContext, TestContext } from "niceeval";
import { diffGraph, expectedArchiveGuard, expectedOutline, expectedTags, expectedTasks, targets, type GraphScope } from "./cases.ts";
import { loadGraph, named, remoteCli, snapshot, withWorker, type Graph } from "./graph.ts";
import { nativeSnapshot, withNative } from "./native.ts";

export type ChangeScope =
  | GraphScope
  | { preset: "tasks" | "outline" | "tag" | "error-guard" };

export type LogseqDb = {
  query<T = unknown>(datalog: string): Promise<T>;
  changes(scope?: ChangeScope): Promise<string[]>;
};

function makeClient(
  before: Graph,
  snap: () => Promise<Graph>,
  runQuery: <T>(datalog: string) => Promise<T>,
): LogseqDb {
  return {
    query: runQuery,
    async changes(scope) {
      const after = await snap();
      if (!scope || !("preset" in scope)) return diffGraph(before, after, scope);
      if (scope.preset === "tasks") return diffGraph(expectedTasks(before, after).expected, after);
      if (scope.preset === "outline") return diffGraph(expectedOutline(before, after).expected, after);
      if (scope.preset === "error-guard") return diffGraph(expectedArchiveGuard(before).expected, after);
      return diffGraph(expectedTags(before, after).expected, after);
    },
  };
}

export async function withLogseq<T>(
  t: Pick<TestContext, "flags" | "sandbox"> | Pick<ScoreTestContext, "flags" | "sandbox">,
  work: (db: LogseqDb) => Promise<T>,
): Promise<T> {
  if (t.flags.target === "lui" || t.flags.target === "lui-cli") {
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
