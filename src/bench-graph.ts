import type { TestContext } from "niceeval";
import { withCliGraph, type Graph } from "./graph.ts";
import { withNativeGraph } from "./native.ts";

export async function withBenchGraph<T>(
  t: Pick<TestContext, "flags" | "sandbox">,
  work: (before: Graph, snap: () => Promise<Graph>) => Promise<T>,
) {
  if (t.flags.target === "lui") {
    const exec = async (name: string, ...args: string[]) =>
      (await t.sandbox.runCommandOrThrow(name, args)).stdout.trim();
    return withNativeGraph(exec, work);
  }
  const exec = async (name: string, ...args: string[]) =>
    (await t.sandbox.runCommandOrThrow(name, args)).stdout;
  return withCliGraph(exec, work);
}
