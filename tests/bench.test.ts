import assert from "node:assert/strict";
import test from "node:test";
import { atlas } from "../evals/fixtures/vault.ts";
import type { Note } from "../evals/fixtures/schema.ts";
import { assess, targets, type Case } from "../src/cases.ts";
import { fixture, graphFlags, named, type Graph } from "../src/graph.ts";

test("personal-v2 is frozen and every note, journal link and tag resolves", () => {
  assert.equal(graphFlags.fixtureDigest, "0be178949fb9ef84bb29a3c1b6fceffb7490578d2b0847556dde5b85dc6eee3d");
  const titles = new Set(atlas.pages.map(p => p.title));
  assert.equal(titles.size, 1493);
  assert.equal(new Set([...titles, ...atlas.tags].map(s => s.toLowerCase().trim())).size, 1507);
  assert.equal(atlas.pages.filter(p => p.journal).length, 505);
  assert.equal(atlas.pages.flatMap(p => p.tasks).length, 2010);
  let blocks = 0;
  function visit(note: Note) {
    blocks++;
    for (const [, target] of note.title.matchAll(/\[\[([^\]]+)\]\]/g)) assert.ok(titles.has(target), target);
    for (const tag of note.tags ?? []) assert.ok(atlas.tags.includes(tag), tag);
    note.children?.forEach(visit);
  }
  for (const p of atlas.pages) {
    if (p.journal) assert.equal(p.journal, p.title);
    [...p.outline, ...p.tasks].forEach(visit);
  }
  assert.equal(blocks, 19357);
});

// Give the fixture independent synthetic IDs. Real CLI import and reload
// are covered by smoke:versions and smoke:lui.
function initial(): Graph {
  let id = 0;
  const tasks: Graph["tasks"] = [];
  const block = (note: Note): Graph["pages"][number] => ({
    id: ++id, title: note.title, children: (note.children ?? []).map(block),
    tags: (note.tags ?? []).map(t => named(tags, t).id!).sort((a, b) => a - b),
  });
  const tags = atlas.tags.map(title => block({ title }));
  const pages = atlas.pages.map(p => {
    const root = block({ title: p.title, children: p.outline });
    for (const task of p.tasks) {
      const item = block(task);
      root.children.push(item);
      tasks.push({
        "db/id": item.id, "block/title": item.title,
        "logseq.property/status": "logseq.property/status." + task.status,
        "logseq.property/priority": "logseq.property/priority." + task.priority,
        "logseq.property/deadline": task.deadline ? Date.parse(task.deadline) : null,
      });
    }
    return root;
  });
  return { pages: [...tags, ...pages], tasks };
}
const before = initial();
const passes = (key: Case, graph: Graph, reply = "") =>
  Object.values(assess(key, before, graph, reply)).every(Boolean);

test("handoff accepts aliases, rejects outdated assignments and any edit", () => {
  fixture(before);
  assert.ok(passes("handoff", before, "B07 找阿玫"));
  assert.ok(!passes("handoff", before, "周嘉禾 R12"));
  const after = structuredClone(before);
  after.pages.at(-1)!.title += "!";
  assert.ok(!passes("handoff", after, "林玫 B07"));
});

test("task updates require the final priority and preserve the archive", () => {
  const after = structuredClone(before);
  const { publish, notify } = targets(after);
  publish["logseq.property/status"] = "logseq.property/status.done";
  notify["logseq.property/status"] = "logseq.property/status.doing";
  assert.ok(!passes("tasks", after));
  notify["logseq.property/priority"] = "logseq.property/priority.high";
  assert.ok(passes("tasks", after));
  named(after.pages, "Atlas Archive").children.pop();
  assert.ok(!passes("tasks", after));
});

test("outline permits paraphrases but requires the correct times and order", () => {
  const after = structuredClone(before);
  const { record } = targets(after);
  const items = ["12/18 18:00 同步灰度说明给客服", "明早十点核对导入错误率"]
    .map((title, i) => ({ id: 90001 + i, title, tags: [], children: [] }));
  record.children.push({ id: 90000, title: "接手安排", children: items, tags: [] });
  assert.ok(passes("outline", after));
  items.reverse();
  assert.ok(!passes("outline", after));
  items.reverse();
  items[1].title = "明早十点半核对导入失败率";
  assert.ok(!passes("outline", after));
});

test("a hashtag in the note cannot substitute for a tag relation", () => {
  const after = structuredClone(before);
  const { tagId, decisions } = targets(after);
  decisions[0].tags.push(tagId);
  const original = decisions[1].title;
  decisions[1].title += " #已拍板";
  assert.ok(!passes("tag", after));
  decisions[1].title = original;
  decisions[1].tags.push(tagId);
  assert.ok(passes("tag", after));
});
