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

type Entity = {
  "db/id": number;
  "block/title": string;
  "block/children"?: Entity[];
  "block/tags"?: Entity[];
};

type Block = {
  id: number | null;
  title: string;
  tags: number[];
  children: Block[];
};

function block(entity: Entity): Block {
  return {
    id: entity["db/id"],
    title: entity["block/title"],
    tags: (entity["block/tags"] ?? []).map(tag => tag["db/id"]).sort((a, b) => a - b),
    children: (entity["block/children"] ?? []).map(block),
  };
}

export async function seed(run: Run) {
  await run("graph", "create");
  await run("upsert", "tag", "--name", "Confirmed");
  for (const page of ["Atlas", "Atlas Archive", "Duty roster"]) {
    await run("upsert", "page", "--page", page);
  }
  for (const [page, shift] of [["Atlas", "Blue"], ["Atlas Archive", "Red"]]) {
    await run("upsert", "block", "--target-page", page, "--blocks",
      "- Release\n  - Shift: " + shift + "\n  - QA signed off\n- Notes\n  - Keep the rollback guide");
    await run("upsert", "task", "--target-page", page, "--content", "Publish build",
      "--status", "todo", "--priority", "high");
  }
  await run("upsert", "task", "--target-page", "Atlas", "--content", "Notify support",
    "--status", "todo", "--priority", "low");
  await run("upsert", "block", "--target-page", "Duty roster", "--blocks",
    "- Red\n  - Owner: Noor\n  - Room: R12\n- Blue\n  - Owner: Mei\n  - Room: B07");
}

export async function snapshot(run: Run) {
  const pages: Block[] = [];
  const { items } = await run<{ items: Entity[] }>("list", "page", "--fields", "id,title",
    "--include-built-in", "false", "--include-journal", "true", "--limit", "500", "--sort", "id");
  for (const page of items) {
    const { root } = await run<{ root: Entity }>("show", "--id", String(page["db/id"]));
    pages.push(block(root));
  }
  type Task = Record<string, string | number | null>;
  const { items: tasks } = await run<{ items: Task[] }>(
    "list", "task", "--fields", "id,title,status,priority,scheduled,deadline",
    "--sort", "id", "--limit", "500");
  return { pages, tasks };
}

export type Graph = Awaited<ReturnType<typeof snapshot>>;

export function named(nodes: Block[], title: string) {
  const matches = nodes.filter(node => node.title === title);
  if (matches.length !== 1) throw new Error("Ambiguous or missing fixture node: " + title);
  return matches[0];
}

export function fixture(graph: Graph) {
  const atlas = named(graph.pages, "Atlas");
  const release = named(atlas.children, "Release");
  const publish = named(atlas.children, "Publish build");
  const notify = named(atlas.children, "Notify support");
  const qa = named(release.children, "QA signed off");
  const tag = named(graph.pages, "Confirmed");
  if (tag.id == null || qa.tags.length) throw new Error("Invalid tag fixture");
  const task = (node: Block) => {
    const row = graph.tasks.find(item => item["db/id"] === node.id);
    if (row?.["logseq.property/status"] !== "logseq.property/status.todo") {
      throw new Error("Missing initial Todo task: " + node.title);
    }
    return row;
  };
  return { release, qa, tag, publish: task(publish), notify: task(notify) };
}
