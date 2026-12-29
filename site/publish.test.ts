import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { lui } from "../src/runtime.ts";

const dist = new URL("./dist/", import.meta.url);
const graph = new URL("graph/", dist);

test("the landing page contains one comparison and links to Publish", () => {
  const page = readFileSync(new URL("index.html", dist), "utf8");
  const data = page.match(/<script[^>]*id="scores-data"[^>]*>(.*?)<\/script>/s);
  assert.ok(data);
  const { groups } = JSON.parse(data[1]);
  assert.ok(groups.length);
  for (const group of groups) {
    assert.deepEqual(group.rows.map((row: { label: string }) => row.label),
      ["2.0.3", "2.0.4", "LUI · " + lui.revision]);
  }
  assert.match(page, /<iframe[^>]*src="\/graph\/index\.html#\/page\/Atlas"/);
  assert.doesNotMatch(page, /如何比较版本|查看运行命令|id="method"|href="#method"|id="cases"/);
  assert.equal(page.match(/<button[^>]*data-run/g)?.length, 1);
  assert.match(page, /<dialog[^>]*id="run".*?pnpm run bench.*?<\/dialog>/s);
  assert.doesNotMatch(page, /首次打开时|原生桌面 API|Skill A\/B|personal-v[23]|id="network"|window\.logseq_db/);
});

test("Publish includes the shared notebook and its browser dependencies", () => {
  const html = readFileSync(new URL("index.html", graph), "utf8");
  assert.ok(html.includes("window.logseq_db=") && html.includes("window.logseq_state="));
  for (const marker of ["Atlas", "十二月调班", "林玫", "河狸书店", "设计心理学", "2026 年终总结", "设备索引"]) {
    assert.ok(html.includes(marker), "Missing page marker for " + marker);
  }
  for (const tag of ["已拍板", "People", "Place", "Project", "Meeting", "Book", "Movie", "TV", "Device", "事件"]) {
    assert.ok(html.includes(tag), "Missing tag " + tag);
  }
  for (const [, path] of html.matchAll(/(?:src|href)="(static\/[^"]+)"/g)) {
    assert.ok(existsSync(new URL(path, graph)), "Missing " + path);
  }
  for (const name of ["db-worker.js", "worker.js", "db-worker-bundle.js", "main.js", "code-editor.js"]) {
    assert.ok(existsSync(new URL("static/js/" + name, graph)), "Missing " + name);
  }
  const files = readdirSync(dist, { recursive: true, encoding: "utf8" });
  assert.deepEqual(files.filter(path => /\.sqlite|\.asar|\.niceeval|logseq-cli\.js|db-worker-node\.js/.test(path)), []);
});

test("the published bundles batch the snapshot and defer indexing during restore", () => {
  const worker = readFileSync(new URL("static/js/db-worker.js", graph), "utf8");
  const main = readFileSync(new URL("static/js/main.js", graph), "utf8");
  assert.ok(worker.includes("new R(null,2,[VJa,!0,HUa,!0],null);Nlb?"), "missing batch reset");
  assert.ok(main.includes("!$APP.m(i1b.J(yq()))&&$APP.m(Zbb("), "missing index scheduler guard");
});
