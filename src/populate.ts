// Run on the disposable machine. Only the public seed crosses the SSH boundary.
import { readFileSync } from "node:fs";
import { atlas } from "../evals/fixtures/vault.ts";
import type { Note, Page, Task } from "../evals/fixtures/schema.ts";

const token = readFileSync("/tmp/logseq-bench/api.curl", "utf8").match(/Bearer ([a-f0-9-]+)/)?.[1];
if (!token) throw new Error("Native app token missing");

async function api<T>(name: string, arg: string): Promise<T> {
  const response = await fetch("http://127.0.0.1:12315/api", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ method: "logseq.cli." + name, args: [arg] }),
    signal: AbortSignal.timeout(45_000),
  });
  const result = await response.json();
  if (!response.ok || result?.error) throw new Error(name + ": " + (result?.error ?? response.status));
  return result;
}

// logseq.cli.importEdn expects Transit JSON. Use verbose maps, keyword keys
// and explicit UUIDs, with no shared string cache between requests.
const escapeText = (s: string) => s.replace(/^[~^`]/, "~$&");
const pageKey = (page: Page) => page.journal
  ? { "~:build/journal": Number(page.journal.replaceAll("-", "")) }
  : { "~:block/title": escapeText(page.title) };
const classes = Object.fromEntries(atlas.tags.map(tag => ["~:" + tag, {}]));
await api("importEdn", JSON.stringify({
  "~:classes": classes,
  "~:pages-and-blocks": atlas.pages.map(page => ({ "~:page": pageKey(page), "~:blocks": [] })),
}));

// Load the actual identities chosen by this worker. Links can point across
// batches, so all pages and custom tags must exist before importing blocks.
type PageRow = { uuid: string; title: string; ident?: string; "journal-day"?: number };
const roots = await api<[PageRow][]>("datascriptQuery",
  "[:find (pull ?p [:block/title :block/uuid :block/journal-day :db/ident]) :where [?p :block/name] (not [?p :logseq.property/built-in? true])]");
const ids = new Map<string, string>();
const tags = new Map<string, string>();
for (const [row] of roots) {
  const date = String(row["journal-day"] ?? "").replace(/^(....)(..)(..)$/, "$1-$2-$3");
  ids.set(date || row.title, row.uuid);
  if (row.ident) tags.set(row.title, "~" + row.ident);
}

function block(node: Note | Task): Record<string, unknown> {
  const refs = new Set<string>();
  const title = node.title.replace(/\[\[([^\]]+)\]\]/g, (_, name: string) => {
    const uuid = ids.get(name);
    if (!uuid) throw new Error("Unknown page link: " + name);
    refs.add(uuid);
    return "[[" + uuid + "]]";
  });
  const data: Record<string, unknown> = { "~:block/title": escapeText(title) };
  if (refs.size) data["~:block/refs"] = [...refs].map(id => ["~:block/uuid", "~u" + id]);
  if (node.children?.length) data["~:build/children"] = node.children.map(block);
  if ("status" in node) {
    data["~:build/tags"] = ["~:logseq.class/Task"];
    data["~:build/properties"] = {
      "~:logseq.property/status": "~:logseq.property/status." + node.status,
      "~:logseq.property/priority": "~:logseq.property/priority." + node.priority,
      ...(node.deadline ? { "~:logseq.property/deadline": Date.parse(node.deadline + "T00:00:00Z") } : {}),
    };
  } else if (node.tags?.length) {
    data["~:build/tags"] = node.tags.map(name => {
      const tag = tags.get(name);
      if (!tag) throw new Error("Unknown tag: " + name);
      return tag;
    });
  }
  return data;
}

// The native desktop HTTP server caps the complete JSON envelope at 1 MiB.
// Keep whole pages together and account for the second layer of JSON escaping.
let batch: unknown[] = [];
let bytes = 0;
async function flush() {
  if (batch.length) await api("importEdn", JSON.stringify({ "~:pages-and-blocks": batch }));
  batch = [];
  bytes = 0;
}
for (const page of atlas.pages) {
  const row = { "~:page": pageKey(page), "~:blocks": [...page.outline, ...page.tasks].map(block) };
  const size = Buffer.byteLength(JSON.stringify(JSON.stringify(row)));
  if (bytes + size > 900_000) await flush();
  batch.push(row);
  bytes += size;
}
await flush();
