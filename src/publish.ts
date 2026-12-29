import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { extractFile, listPackage, statFile } from "@electron/asar";
import { command, graphFlags, withWorker } from "./graph.ts";
import { publishSearchCache } from "./publish-search.js";
import { current, releaseFiles } from "./runtime.ts";

const exec = promisify(execFile);
const repo = "logseq_db_Bench";
const { cli, database, runtime } = releaseFiles(current);
const output = resolve("site/public/graph");

// Only patch the verified Publish distribution. A changed release must fail
// here instead of silently modifying a different minified function.
function replaceOnce(js: string, before: string, after: string) {
  const index = js.indexOf(before);
  if (index < 0 || index !== js.lastIndexOf(before)) throw new Error("Review Logseq Publish startup for " + current);
  return js.replace(before, () => after);
}

function browserAsset(path: string, bytes: Buffer) {
  if (path === "js/db-worker.js") {
    // frontend.worker.handler.maintenance/reset-db! loads the entire immutable
    // snapshot. frontend.publishing restores the repository immediately after
    // it, so avoid broadcasting it a second time as an interactive edit.
    const js = bytes.toString();
    if (!js.includes('HUa=new A(null,"batch-tx-report?"') || !js.includes('VJa=\nnew A(null,"reset-conn!"')) {
      throw new Error("Missing Logseq batch restore metadata");
    }
    const batched = replaceOnce(js, "new R(null,1,[VJa,!0],null);Nlb?", "new R(null,2,[VJa,!0,HUa,!0],null);Nlb?");
    // get-dbs already awaits sqlite-open. Restore only the Publish search DB.
    const open = 'C0(z0(),new R(null,3,[oL,t(H0),Xy,"/search-db.sqlite",yD,"c"],null))';
    const restored = replaceOnce(batched, open,
      `benchSearch.open(t(H0),path=>${open.replace('"/search-db.sqlite"', "path")})`);
    // Logseq writes user_version only after the final FTS batch succeeds.
    const complete = 'b.exec("PRAGMA user_version \\x3d "+w.h(6));';
    const worker = replaceOnce(restored, complete, complete + "void benchSearch.save(t(H0),b);");
    return `const benchSearch=(${publishSearchCache})(self,"${current}");\n${worker}`;
  }
  if (path === "js/publishing/main.js") {
    // frontend.handler.events/schedule-search-index-build! already retries
    // when busy. Include :db/restoring? so the initial empty connection
    // cannot start indexing ahead of the populated one.
    const js = bytes.toString();
    if (!js.includes('i1b=new $APP.F("db","restoring?"') || !js.includes("i1b.J(yq())")) {
      throw new Error("Missing Logseq restore state");
    }
    const idle = "$APP.m(Zbb(a,$APP.A([Ybb,5E3],0)))?($APP.Ld(etf,null),w8c(a))";
    const deferred = replaceOnce(js, idle, "!$APP.m(i1b.J(yq()))&&" + idle);
    const publishing = '"\\x26publishing\\x3d"+$APP.Q.J(!0)';
    const versioned = replaceOnce(deferred, publishing, publishing + '+"&snapshot="+window.logseqBenchSnapshot');
    // Publish can switch to journals-nav after returning home from a page.
    // Change both titles without altering the navigation handlers or Atlas.
    const home = replaceOnce(versioned, 'up,"home-nav",Ao,N,pkd,HB', 'up,"home-nav",Ao,"Logseq Bench",pkd,HB');
    return replaceOnce(home, 'Ao,T.Z($APP.A([gS],0)),pkd,function(O)', 'Ao,"Logseq Bench",pkd,function(O)');
  }
  return bytes;
}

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
    writeFileSync(file, browserAsset(path, extractFile(asar, path)));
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
    { cwd, timeout: 100_000, env: { HOME: cwd, TZ: "UTC", PATH: dirname(process.execPath) + ":/usr/bin:/bin", ...(process.env.LD_LIBRARY_PATH ? { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH } : {}) } })).stdout);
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
    return replaceOnce(html, "window.logseq_db=",
      `window.logseqBenchSnapshot="${graphFlags.fixtureDigest}";window.logseq_db=`);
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
