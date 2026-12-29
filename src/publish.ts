import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { extractFile, listPackage, statFile } from "@electron/asar";
import { command, withWorker } from "./graph.ts";
import { current, releaseFiles } from "./runtime.ts";

const exec = promisify(execFile);
const repo = "logseq_db_Bench";
const { cli, database, runtime } = releaseFiles(current);
const output = resolve("site/public/graph");

// Mirror logseq.publishing.export. Both entry points must come from the
// publishing build, never the editable desktop app or its Node entry points.
function assets(asar: string, dir: string) {
  for (const name of listPackage(asar, { isPack: false })) {
    if (!/^\/(css|icons|img|js)\//.test(name) || name.endsWith(".map") ||
        /^\/js\/(main|code-editor|db-worker-node|logseq-cli|preload)\.js$/.test(name)) continue;
    const path = name.slice(1);
    if ("files" in statFile(asar, path)) continue;
    const file = resolve(dir, "static", path.replace(/^js\/publishing\//, "js/"));
    mkdirSync(dirname(file), { recursive: true });
    const bytes = extractFile(asar, path);
    if (path !== "js/publishing/main.js") {
      writeFileSync(file, bytes);
      continue;
    }
    // Logseq 2.0.4 multiplexes Transit strings and Comlink RPC on one worker.
    // Comlink tries Object.assign({}, event.data) even for a 20 MB string,
    // enumerating each character. Leave those messages to Logseq's listener.
    const js = bytes.toString();
    const listener = "function Z(U){if(U&&U.data)if(h(G,U.origin))";
    if (js.split(listener).length !== 2) throw new Error("Review Comlink guard for this Logseq release");
    writeFileSync(file, js.replace(listener, 'function Z(U){if(U&&U.data&&typeof U.data!=="string")if(h(G,U.origin))'));
  }
  for (const path of ["css/custom.css", "css/export.css", "js/custom.js"]) {
    writeFileSync(resolve(dir, "static", path), "");
  }
}

// The 2.0.4 worker accepts a Transit vector. Maps use the Transit "^ "
// marker and "~:" keywords. Only the HTML field is used for this asset-free fixture.
async function exportHtml(cwd: string) {
  const run = command(async (...args) => (await exec(process.execPath, [fileURLToPath(cli),
    ...args, "--root-dir", cwd, "--graph", "Bench", "--output", "json", "--timeout-ms", "90000"],
    { cwd, timeout: 100_000, env: { HOME: cwd, TZ: "UTC", PATH: dirname(process.execPath) + ":/usr/bin:/bin" } })).stdout);
  const graph = resolve(cwd, "graphs/Bench");
  mkdirSync(graph, { recursive: true });
  copyFileSync(database, resolve(graph, "db.sqlite"));
  return withWorker(run, async () => {
    await run("graph", "info");
    const { servers } = await run<{ servers: {repo: string, port: number, revision: string, owned: boolean}[] }>("server", "list");
    const server = servers.find(s => s.repo === repo && s.owned && s.revision === runtime.revision);
    if (!server || !Number.isInteger(server.port)) throw new Error("Missing Logseq publishing worker");
    const argsTransit = JSON.stringify([repo, ["^ ", "~:repo", repo,
      "~:repo-config", ["^ ", "~:publishing/all-pages-public?", true, "~:default-home", ["^ ", "~:page", "Atlas"]],
      "~:app-state", ["^ ", "~:ui/theme", "dark", "~:ui/radix-color", "~:cyan"],
      "~:html-options", ["^ ", "~:title", "Logseq Bench"]]]);
    const response = await fetch(`http://127.0.0.1:${server.port}/v1/invoke`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({ method: "thread-api/build-publishing-html", argsTransit }),
    });
    if (!response.ok) throw new Error("Logseq Publish failed with HTTP " + response.status);
    const fields = JSON.parse((await response.json()).resultTransit);
    const html = fields[fields.indexOf("~:html") + 1];
    if (typeof html !== "string" || !html.includes("window.logseq_db=") || !html.includes("十二月调班")) {
      throw new Error("Logseq Publish returned an incomplete notebook");
    }
    return html;
  });
}

export async function publish(asar: string) {
  const cwd = mkdtempSync("/tmp/agent-runs/logseq-bench/publish-");
  const dir = resolve(cwd, "graph");
  try {
    assets(asar, dir);
    writeFileSync(resolve(dir, "index.html"), await exportHtml(cwd));
    mkdirSync(dirname(output), { recursive: true });
    rmSync(output, { recursive: true, force: true });
    renameSync(dir, output);
    console.log("Logseq Publish ready", output);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
