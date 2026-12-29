import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { atlas } from "../evals/fixtures/vault.ts";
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
  assert.match(page, /<iframe[^>]*src="\/graph\/index.html#\/page\/Atlas"/);
  assert.doesNotMatch(page, /Skill A\/B|personal-v2|id="network"|window\.logseq_db/);
});

test("Publish includes the shared notebook and its browser dependencies", () => {
  const html = readFileSync(new URL("index.html", graph), "utf8");
  assert.ok(html.includes("window.logseq_db=") && html.includes("window.logseq_state="));
  for (const page of atlas.pages) {
    const marker = page.journal ? page.journal.replaceAll("-", "") : page.title;
    assert.ok(html.includes(marker), "Missing page marker for " + page.title);
  }
  for (const tag of atlas.tags) assert.ok(html.includes(tag), "Missing tag " + tag);
  for (const [, path] of html.matchAll(/(?:src|href)="(static\/[^"]+)"/g)) {
    assert.ok(existsSync(new URL(path, graph)), "Missing " + path);
  }
  for (const name of ["db-worker.js", "worker.js", "db-worker-bundle.js", "main.js", "code-editor.js"]) {
    assert.ok(existsSync(new URL("static/js/" + name, graph)), "Missing " + name);
  }
  const files = readdirSync(dist, { recursive: true, encoding: "utf8" });
  assert.deepEqual(files.filter(path => /\.sqlite|\.asar|\.niceeval|logseq-cli\.js|db-worker-node\.js/.test(path)), []);
});
