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

export type EntityAttrs = Record<string, string[]>;

const STRUCTURAL_ATTR_SPECS: readonly (readonly [string, readonly string[]])[] = [
  ["block/alias", ["block/alias", ":block/alias", "alias"]],
  ["block/link", ["block/link", ":block/link", "link"]],
  ["logseq.property/assignee", ["logseq.property/assignee", ":logseq.property/assignee"]],
  ["logseq.property/template-applied-to", ["logseq.property/template-applied-to", ":logseq.property/template-applied-to"]],
  ["logseq.property.repeat/repeated?", ["logseq.property.repeat/repeated?", ":logseq.property.repeat/repeated?"]],
  ["logseq.property.repeat/recur-unit", ["logseq.property.repeat/recur-unit", ":logseq.property.repeat/recur-unit"]],
  ["logseq.property.repeat/recur-frequency", ["logseq.property.repeat/recur-frequency", ":logseq.property.repeat/recur-frequency"]],
  ["logseq.property.view/type", ["logseq.property.view/type", ":logseq.property.view/type"]],
  ["logseq.property.view/gallery-asset-property", ["logseq.property.view/gallery-asset-property", ":logseq.property.view/gallery-asset-property"]],
  ["logseq.property.view/group-by-property", ["logseq.property.view/group-by-property", ":logseq.property.view/group-by-property"]],
  ["logseq.property.table/sorting", ["logseq.property.table/sorting", ":logseq.property.table/sorting"]],
  ["logseq.property.class/extends", ["logseq.property.class/extends", ":logseq.property.class/extends"]],
  ["logseq.property.class/properties", ["logseq.property.class/properties", ":logseq.property.class/properties"]],
  ["logseq.property/classes", ["logseq.property/classes", ":logseq.property/classes"]],
  ["logseq.property/ui-position", ["logseq.property/ui-position", ":logseq.property/ui-position"]],
  ["block/closed-value-property", ["block/closed-value-property", ":block/closed-value-property", "closed-value-property"]],
];

export const SNAPSHOT_PULL_SPEC = `[:db/id :block/title :block/uuid :block/journal-day :block/order :block/parent :block/tags
  {:logseq.property/status [:db/ident]} {:logseq.property/priority [:db/ident]}
  :logseq.property/scheduled :logseq.property/deadline
  :block/alias :block/link :logseq.property/assignee :logseq.property/template-applied-to
  :logseq.property.repeat/repeated? {:logseq.property.repeat/recur-unit [:db/ident]}
  {:logseq.property.repeat/recur-frequency [:logseq.property/value]}
  {:logseq.property.view/type [:db/ident]}
  {:logseq.property.view/gallery-asset-property [:db/ident]}
  {:logseq.property.view/group-by-property [:db/ident]}
  :logseq.property.table/sorting
  :logseq.property.class/extends :logseq.property.class/properties
  :logseq.property/classes :logseq.property/ui-position
  :block/closed-value-property]`;

export const USER_PROPS_QUERY = `[:find ?e ?attr ?v
  :where
  [?prop :block/tags :logseq.class/Property]
  (not [?prop :logseq.property/built-in? true])
  (not [?prop :logseq.property/deleted-at])
  [?prop :db/ident ?attr]
  [?e ?attr ?v]
  (not [?e :logseq.property/deleted-at])]`;

function normKw(value: unknown): string {
  return String(value ?? "").replace(/^:/, "");
}

function serializeAttrItem(val: unknown): string {
  if (val == null) return "";
  if (typeof val === "string") return val.replace(/^:/, "");
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (Array.isArray(val)) return JSON.stringify(val.map(serializeAttrItem));
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    const ident = obj["db/ident"] ?? obj[":db/ident"] ?? obj["ident"];
    if (typeof ident === "string") return normKw(ident);
    const numVal = obj["logseq.property/value"] ?? obj[":logseq.property/value"] ?? obj["value"];
    if (numVal !== undefined) return String(numVal);
    const dbId = obj["db/id"] ?? obj[":db/id"] ?? obj["id"];
    if (typeof dbId === "number") return "#" + dbId;
    const keys = Object.keys(obj).sort();
    return "{" + keys.map(k => normKw(k) + ":" + serializeAttrItem(obj[k])).join(",") + "}";
  }
  return String(val);
}

function addAttrValues(target: Record<number, EntityAttrs>, entityId: number, attrName: string, rawVal: unknown) {
  if (rawVal === undefined || rawVal === null) return;
  const items = Array.isArray(rawVal) && attrName !== "logseq.property.table/sorting"
    ? rawVal.map(serializeAttrItem).filter(Boolean)
    : [serializeAttrItem(rawVal)].filter(Boolean);
  if (items.length === 0) return;
  const bucket = (target[entityId] ??= {});
  const merged = new Set([...(bucket[attrName] ?? []), ...items]);
  bucket[attrName] = [...merged].sort();
}

export function collectEntityAttrs(
  rawEntities: readonly Record<string, unknown>[],
  userPropRows: readonly [number, unknown, unknown][] = [],
): Record<number, EntityAttrs> {
  const attrs: Record<number, EntityAttrs> = {};
  const knownIds = new Set<number>();
  for (const row of rawEntities) {
    const id = Number(row["db/id"] ?? row["id"]);
    if (!Number.isFinite(id)) continue;
    knownIds.add(id);
    for (const [canonical, keys] of STRUCTURAL_ATTR_SPECS) {
      for (const key of keys) {
        if (row[key] !== undefined) {
          addAttrValues(attrs, id, canonical, row[key]);
          break;
        }
      }
    }
  }
  for (const [entityId, rawAttr, rawVal] of userPropRows) {
    if (!knownIds.has(entityId)) continue;
    addAttrValues(attrs, entityId, normKw(rawAttr), rawVal);
  }
  return attrs;
}

export function extractTasksFromRows(rows: readonly Record<string, unknown>[]) {
  type Task = Record<string, string | number | null>;
  const tasks: Task[] = [];
  for (const row of rows) {
    const rawStatus = (row["logseq.property/status"] ?? row[":logseq.property/status"]) as Record<string, unknown> | undefined;
    const statusIdent = rawStatus?.["db/ident"] ?? rawStatus?.[":db/ident"] ?? rawStatus?.["ident"];
    if (typeof statusIdent !== "string") continue;
    const rawPriority = (row["logseq.property/priority"] ?? row[":logseq.property/priority"]) as Record<string, unknown> | undefined;
    const priorityIdent = rawPriority?.["db/ident"] ?? rawPriority?.[":db/ident"] ?? rawPriority?.["ident"];
    const id = Number(row["db/id"] ?? row["id"]);
    const title = String(row["block/title"] ?? row["title"] ?? "");
    const uuid = String(row["block/uuid"] ?? row["uuid"] ?? "");
    const scheduled = (row["logseq.property/scheduled"] ?? row[":logseq.property/scheduled"] ?? null) as number | null;
    const deadline = (row["logseq.property/deadline"] ?? row[":logseq.property/deadline"] ?? null) as number | null;
    tasks.push({
      "db/id": id,
      "block/title": title,
      uuid,
      "logseq.property/status": normKw(statusIdent),
      "logseq.property/priority": typeof priorityIdent === "string" ? normKw(priorityIdent) : null,
      "logseq.property/scheduled": typeof scheduled === "number" ? scheduled : null,
      "logseq.property/deadline": typeof deadline === "number" ? deadline : null,
    });
  }
  return tasks.sort((a, b) => Number(a["db/id"]) - Number(b["db/id"]));
}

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

type Row = Record<string, unknown> & {
  "db/id": number; "block/title": string; "block/order": string; "block/uuid": string; "block/journal-day"?: number;
  "block/parent"?: { "db/id": number }; "block/tags"?: { "db/id": number }[];
};

export async function snapshot(run: Run): Promise<Graph> {
  const query = async (where: string) => {
    const { result } = await run<{ result: [Row][] }>("query", "--query",
      `[:find (pull ?e ${SNAPSHOT_PULL_SPEC})
        :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :logseq.property/deleted-at]) ${where} (not [?e :logseq.property/deleted-at])]`);
    return result.map(([r]) => r);
  };
  const toTree = (r: Row): TreeNode => ({
    journal: r["block/journal-day"], id: r["db/id"], title: r["block/title"], uuid: r["block/uuid"], order: r["block/order"],
    parent: r["block/parent"] && { id: r["block/parent"]["db/id"] },
    tags: r["block/tags"]?.map(t => ({ id: t["db/id"] })),
  });
  const rawRoots = await query("[(identity ?p) ?e]");
  const rawRows = await query("[?e :block/page ?p]");
  const { result: userPropRows } = await run<{ result: [number, unknown, unknown][] }>("query", "--query", USER_PROPS_QUERY);
  const pages = pageTrees(rawRoots.map(toTree), rawRows.map(toTree));
  const tasks = extractTasksFromRows(rawRows);
  const attrs = collectEntityAttrs([...rawRoots, ...rawRows], userPropRows ?? []);
  return { pages, tasks, attrs };
}

export type Graph = {
  pages: Block[];
  tasks: Record<string, string | number | null>[];
  attrs?: Record<number, EntityAttrs>;
};

export function named(nodes: Block[], title: string) {
  const matches = nodes.filter(node => node.title === title);
  if (matches.length !== 1) throw new Error("Ambiguous or missing fixture node: " + title);
  return matches[0];
}
