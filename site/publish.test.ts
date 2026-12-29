import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { lui } from "../src/runtime.ts";
import { graphFlags } from "../src/graph.ts";

const dist = new URL("./dist/", import.meta.url);
const graph = new URL("graph/", dist);
const release = process.env.LOGSEQ_BENCH_RELEASE === "1";
const base = release ? "/logseq-bench/" : "/";

test("the landing page contains one comparison and links to the notebook", () => {
  const page = readFileSync(new URL("index.html", dist), "utf8");
  const data = page.match(/<script[^>]*id="scores-data"[^>]*>(.*?)<\/script>/s);
  assert.ok(data);
  const { groups } = JSON.parse(data[1]);
  assert.ok(groups.length);
  for (const group of groups) {
    assert.deepEqual(group.rows.map((row: { label: string }) => row.label),
      ["2.0.3", "2.0.4", "LUI " + lui.revision]);
  }
  assert.ok(page.includes(`href="${base}notebook/"`));
  assert.ok(page.includes(`href="${base}traces/"`));
  assert.match(page, /<h1>Logseq Bench<\/h1>\s*<a href="https:\/\/niceeval\.com\/">Powered by <span class="ref">NiceEval<\/span><\/a>/);
  assert.match(page, /id="comparison"[^>]*>\s*<div id="ranking">/);
  assert.doesNotMatch(page, /id="scope-label"|<small>\d+ 道题/);
  assert.doesNotMatch(page, /如何比较版本|查看运行命令|id="method"|href="#method"|id="cases"/);
  assert.match(page, /<footer>\s*<span>Logseq Bench<\/span>\s*<a class="ref" href="https:\/\/logseq\.com\/">Logseq<\/a>\s*<a href="#top">回到顶部 ↑<\/a>\s*<\/footer>/);
  assert.doesNotMatch(page, /独立评测项目|Logseq 源码与许可|首次打开时|原生桌面 API|Skill A\/B|personal-v[23]|id="network"|window\.logseq_db/);
});

test("only the notebook page embeds the published graph", () => {
  for (const path of ["index.html", "traces/index.html"]) {
    const html = readFileSync(new URL(path, dist), "utf8");
    assert.doesNotMatch(html, /<iframe\b|id="graph"|graph\/index\.html|graph\/static\//);
  }
  const notebook = readFileSync(new URL("notebook/index.html", dist), "utf8");
  assert.equal(notebook.match(/<iframe\b/g)?.length, 1);
  assert.ok(notebook.includes(`src="${base}graph/index.html#/graph"`));
  assert.doesNotMatch(notebook, /id="scores-data"|id="trace-index"/);
});

test("shared navigation links to the benchmark repository and omits the command dialog", () => {
  for (const path of ["index.html", "traces/index.html", "notebook/index.html"]) {
    const page = readFileSync(new URL(path, dist), "utf8");
    const nav = page.match(/<nav\b[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
    assert.match(page, /<link rel="icon" href="data:,">/);
    const header = page.match(/<header\b[^>]*>(.*?)<\/header>/s)?.[1] ?? "";
    assert.match(header, /class="home-link"[^>]*>NiceEval LogseqBench<\/a>/);
    assert.doesNotMatch(header, /<img\b/);
    assert.deepEqual([...nav.matchAll(/<a class="ref"[^>]*>([^<]+)<\/a>/g)].map(m => m[1]),
      ["排行榜", "效率对比", "执行轨迹", "评估 Graph", "GitHub"]);
    assert.ok(nav.includes('href="https://github.com/NiceEval/logseq-bench"'));
    assert.ok(nav.includes(`href="${base}notebook/"`));
    assert.equal(nav.match(/aria-current=/g)?.length, 1);
    if (path === "notebook/index.html") {
      assert.match(nav, /id="notebook"[^>]*aria-current="page"/);
      assert.ok(nav.includes(`href="${base}#scores"`));
      assert.ok(nav.includes(`href="${base}#trends"`));
    }
    assert.doesNotMatch(page, /data-run|id="run"|运行评测|pnpm run bench/);
  }
});

test("language links stay on the same page and share benchmark content", () => {
  for (const path of ["", "traces/", "notebook/"]) {
    const zh = readFileSync(new URL(path + "index.html", dist), "utf8");
    const en = readFileSync(new URL("en/" + path + "index.html", dist), "utf8");
    assert.match(zh, /<html\b[^>]*\slang="zh-CN"[^>]*>/);
    assert.match(en, /<html\b[^>]*\slang="en"[^>]*>/);
    assert.ok(zh.includes(`id="language" href="${base}en/${path}" hreflang="en"`));
    assert.ok(en.includes(`id="language" href="${base}${path}" hreflang="zh-CN"`));
    const nav = en.match(/<nav\b[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
    assert.deepEqual([...nav.matchAll(/<a class="ref"[^>]*>([^<]+)<\/a>/g)].map(m => m[1]),
      ["Leaderboard", "Efficiency", "Traces", "Evaluation Graph", "GitHub"]);
    assert.equal(nav.match(/aria-current=/g)?.length, 1);
    assert.ok(nav.includes(`href="${base}en/notebook/"`));
    assert.ok(nav.includes(`href="${base}en/traces/"`));
    if (path === "notebook/") {
      assert.ok(zh.includes('title="评估 Graph"'));
      assert.ok(en.includes(`src="${base}graph/index.html#/graph"`));
      assert.ok(en.includes('title="Evaluation Graph"'));
    } else {
      assert.doesNotMatch(en, /<iframe\b|graph\/index\.html|graph\/static\//);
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
