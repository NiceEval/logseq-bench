import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Note, Task } from "../evals/fixtures/schema.ts";
import { atlas } from "../evals/fixtures/vault.ts";
import { command, fixture, snapshot, withWorker } from "./graph.ts";
import { releaseFiles, type Release } from "./runtime.ts";

const exec = promisify(execFile);
const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

// Logseq's human-readable EDN importer resolves page references and creates
// real journals, named tags and typed task properties in the target release.
function keyword(name: string) {
  if (!/^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name)) throw new Error("Invalid tag " + name);
  return ":" + name;
}

// ISO links must target the imported journal. A literal ISO title would
// also create a second, ordinary page in Logseq's default English locale.
function pageLinks(text: string) {
  return text.replace(/\[\[(\d{4})-(\d{2})-(\d{2})\]\]/g, (_, year, month, day) => {
    const date = Number(day);
    const name = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[Number(month) - 1];
    const suffix = [11, 12, 13].includes(date) ? "th" : (["th", "st", "nd", "rd"][date % 10] ?? "th");
    return "[[" + name + " " + date + suffix + ", " + year + "]]";
  });
}

function block(node: Note | Task): string {
  const fields = [":block/title " + JSON.stringify(pageLinks(node.title))];
  if ("status" in node) {
    const props = [":logseq.property/status :logseq.property/status." + node.status,
      ":logseq.property/priority :logseq.property/priority." + node.priority];
    if (node.deadline) props.push(":logseq.property/deadline " + Date.parse(node.deadline + "T00:00:00Z"));
    fields.push(":build/tags [:logseq.class/Task]", ":build/properties {" + props.join(" ") + "}");
  } else if (node.tags?.length) {
    fields.push(":build/tags [" + node.tags.map(keyword).join(" ") + "]");
  }
  if (node.children?.length) fields.push(":build/children [" + node.children.map(block).join(" ") + "]");
  return "{" + fields.join(" ") + "}";
}

function documentEdn() {
  const classes = atlas.tags.map(tag => keyword(tag) + " {}").join(" ");
  const header = "{:logseq.db.sqlite.export/export-type :graph-human :extract-content-refs? true " +
    ":translate-property-values? true :classes {" + classes + "} :pages-and-blocks [\n";
  const records = atlas.pages.map(page => {
    const title = page.journal ? ":build/journal " + page.journal.replaceAll("-", "") :
      ":block/title " + JSON.stringify(page.title);
    return "{:page {" + title + "} :blocks [" + [...page.outline, ...page.tasks].map(block).join(" ") + "]}";
  });
  // One import resolves all cross-page references. Independent batches of
  // graph-human create duplicate pages and tag identities on these releases.
  return header + records.join("\n") + "]}";
}

export async function buildGraph(version: Release) {
  const { cli, database } = releaseFiles(version);
  const output = fileURLToPath(database);
  if (existsSync(output) && existsSync(output + ".sha256") &&
      hash(output) === readFileSync(output + ".sha256", "utf8")) return;
  const root = "/tmp/agent-runs/logseq-bench";
  mkdirSync(root, { recursive: true });
  const cwd = mkdtempSync(root + "/seed-");
  console.log("Preparing personal graph for Logseq", version);
  const run = command(async (...args) => (await exec(process.execPath, [
    fileURLToPath(cli), ...args, "--graph", "Bench", "--root-dir", cwd + "/data", "--output", "json",
  ], { cwd, timeout: 480_000, maxBuffer: 32_000_000,
    env: { HOME: cwd, PATH: dirname(process.execPath) + ":/usr/bin:/bin", TZ: "UTC" } })).stdout);
  try {
    await withWorker(run, async () => {
      writeFileSync(cwd + "/input.edn", documentEdn());
      await run("graph", "import", "--type", "edn", "--input", cwd + "/input.edn", "--timeout-ms", "360000");
      fixture(await snapshot(run));
      await run("graph", "export", "--type", "sqlite", "--file", cwd + "/graph.sqlite");
    });
    renameSync(cwd + "/graph.sqlite", output);
    writeFileSync(output + ".sha256", hash(output));
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}
