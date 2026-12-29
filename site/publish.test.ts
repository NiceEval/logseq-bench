import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { graphFlags } from "../src/graph.ts";
import { targets } from "./scores.js";

const dist = new URL("./dist/", import.meta.url);
const graph = new URL("graph/", dist);
const release = process.env.LOGSEQ_BENCH_RELEASE === "1";
const base = release ? "/logseq-bench/" : "/";

test("the landing page embeds configured targets and links to notebook and traces", () => {
  const page = readFileSync(new URL("index.html", dist), "utf8");
  const data = page.match(/<script[^>]*id="scores-data"[^>]*>(.*?)<\/script>/s);
  assert.ok(data);
  const { groups } = JSON.parse(data[1]);
  assert.ok(groups.length);
  for (const group of groups) {
    assert.deepEqual(group.rows.map((row: { label: string }) => row.label),
      targets.map(target => target.label));
  }
  assert.ok(page.includes(`href="${base}notebook/"`));
  assert.ok(page.includes(`href="${base}traces/"`));
});

test("only the notebook page embeds the published graph", () => {
  for (const path of ["index.html", "traces/index.html"]) {
    const html = readFileSync(new URL(path, dist), "utf8");
    assert.doesNotMatch(html, /<iframe\b|graph\/index\.html/);
  }
  const notebook = readFileSync(new URL("notebook/index.html", dist), "utf8");
  assert.equal(notebook.match(/<iframe\b/g)?.length, 1);
  assert.ok(notebook.includes(`src="${base}graph/index.html#/graph"`));
});

test("language routes share identical benchmark data", () => {
  for (const path of ["", "traces/", "notebook/"]) {
    const zh = readFileSync(new URL(path + "index.html", dist), "utf8");
    const en = readFileSync(new URL("en/" + path + "index.html", dist), "utf8");
    assert.match(zh, /<html\b[^>]*\slang="zh-CN"[^>]*>/);
    assert.match(en, /<html\b[^>]*\slang="en"[^>]*>/);
    assert.ok(zh.includes(`href="${base}en/${path}"`));
    assert.ok(en.includes(`href="${base}${path}"`));
    if (path !== "notebook/") {
      const data = /<script[^>]*type="application\/json"[^>]*>(.*?)<\/script>/s;
      assert.ok(zh.match(data)?.[1]);
      assert.equal(en.match(data)?.[1], zh.match(data)?.[1]);
    }
  }
});

test("Publish includes the shared notebook and its browser dependencies", () => {
  const html = readFileSync(new URL("index.html", graph), "utf8");
  assert.ok(html.includes("window.logseq_db=") && html.includes("window.logseq_state="));
  assert.ok(html.includes(`window.logseqBenchSnapshot="${graphFlags.fixtureDigest}"`));
  for (const marker of ["Atlas", "十二月调班", "林玫", "河狸书店", "设计心理学", "2026 年终总结", "我的设备", "稍后读"]) {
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
  assert.ok(main.includes('up,"home-nav",Ao,"Logseq Bench",pkd,HB'));
  assert.match(main, /"journals-nav".{0,100}Ao,"Logseq Bench",pkd/);
  assert.ok(main.includes('"&snapshot="+window.logseqBenchSnapshot'));
  assert.ok(worker.includes("benchSearch.open(t(H0),path=>"));
  assert.ok(worker.includes('b.exec("PRAGMA user_version \\x3d "+w.h(6));void benchSearch.save(t(H0),b);'));
});

test("release pages and trace details resolve under the same site prefix", { skip: !release }, () => {
  const page = readFileSync(new URL("traces/index.html", dist), "utf8");
  assert.ok(page.includes(`href="${base}#scores"`));
  for (const html of [page, readFileSync(new URL("index.html", dist), "utf8"), readFileSync(new URL("notebook/index.html", dist), "utf8")]) {
    for (const [, path] of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
      assert.ok(path.startsWith(base), "Escaped site prefix: " + path);
      if (path.includes("/_astro/")) assert.ok(existsSync(new URL(path.slice(base.length), dist)));
    }
  }
  const index = page.match(/<script[^>]*id="trace-index"[^>]*>(.*?)<\/script>/s);
  assert.ok(index);
  const { records } = JSON.parse(index[1]);
  assert.ok(records.length > 0);
  for (const { key } of records) {
    const detail = JSON.parse(readFileSync(new URL(`traces/${key}.json`, dist), "utf8"));
    assert.ok(Array.isArray(detail.calls) && Array.isArray(detail.checks));
  }
});
