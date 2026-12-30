import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  assess, diffGraph, expectedArchiveGuard, expectedArchiveGuardRollback, expectedTasksRollback, isDec20Date, targets, type Case,
} from "../src/cases.ts";
import { formatOutline, replacePageRefs } from "../src/logseq-db.ts";
import { nativeSnapshot } from "../src/native.ts";
import { dayTitle, graphFlags, named, type Graph } from "../src/graph.ts";
import { logseqTasteReviewer } from "../src/taste.ts";

test("static bench.sqlite fixture is present and valid SQLite", () => {
  const file = resolve("evals/fixtures/bench.sqlite");
  assert.ok(existsSync(file));
  assert.equal(readFileSync(file).subarray(0, 16).toString("utf8"), "SQLite format 3\0");
  assert.equal(graphFlags.fixture, "personal-v3");
  assert.match(graphFlags.fixtureDigest, /^[a-f0-9]{64}$/);
});

// Minimal synthetic graph mirroring the anchor structure in bench.sqlite for fast unit tests.
function initial(): Graph {
  const pages: Graph["pages"] = [
    { id: 1, title: "已拍板", tags: [], children: [] },
    { id: 2, title: "Research", tags: [], children: [] },
    { id: 3, title: "复盘笔记", tags: [], children: [] },
    {
      id: 10, title: "Atlas", tags: [], children: [
        {
          id: 11, title: "12 月 19 日开门前的小流量上线", tags: [], children: [
            { id: 12, title: "交接记录", tags: [], children: [
              { id: 13, title: "12 月 11 日，嘉禾试过回滚。", tags: [], children: [] },
            ] },
          ],
        },
        { id: 14, title: "把回滚包放到值班机", tags: [], children: [] },
        { id: 15, title: "给客服发灰度说明", tags: [], children: [] },
        { id: 16, title: "复查导入失败率", tags: [], children: [] },
      ],
    },
    {
      id: 20, title: "Atlas Archive", tags: [], children: [
        { id: 21, title: "把回滚包放到值班机", tags: [], children: [] },
      ],
    },
    {
      id: 30, title: "Atlas 上线碰头", tags: [], children: [
        {
          id: 31, title: "退货单重复怎么办", tags: [], children: [
            { id: 32, title: "最终定了，重复的单子单独列出来让店员核对，其余的照常入账。", tags: [], children: [] },
          ],
        },
      ],
    },
    {
      id: 40, title: "松果移动端评审", tags: [], children: [
        {
          id: 41, title: "手势", tags: [], children: [
            { id: 42, title: "小徐和设计都签字了，左滑只归档，删除藏进长按菜单。", tags: [], children: [] },
          ],
        },
      ],
    },
    {
      id: 50, title: "松果十一月回看", tags: [], children: [
        { id: 51, title: "定了，编辑退回稿件时保留原附件，免得作者重新传。", tags: [1], children: [] },
      ],
    },
  ];
  const tasks: Graph["tasks"] = [
    { "db/id": 14, "block/title": "把回滚包放到值班机", "logseq.property/status": "logseq.property/status.todo", "logseq.property/priority": "logseq.property/priority.high", "logseq.property/deadline": null },
    { "db/id": 15, "block/title": "给客服发灰度说明", "logseq.property/status": "logseq.property/status.todo", "logseq.property/priority": "logseq.property/priority.low", "logseq.property/deadline": null },
    { "db/id": 16, "block/title": "复查导入失败率", "logseq.property/status": "logseq.property/status.todo", "logseq.property/priority": "logseq.property/priority.high", "logseq.property/deadline": null },
    { "db/id": 21, "block/title": "把回滚包放到值班机", "logseq.property/status": "logseq.property/status.todo", "logseq.property/priority": "logseq.property/priority.high", "logseq.property/deadline": null },
  ];
  return { pages, tasks };
}

const before = initial();
const passes = (key: Case, graph: Graph, reply = "") =>
  Object.values(assess(key, before, graph, reply)).every(Boolean);

test("handoff accepts aliases, factual afternoon mentions, and rejects outdated assignments or edits", () => {
  targets(before);
  assert.ok(passes("handoff", before, "B07 找阿玫"));
  assert.ok(passes("handoff", before, "林玫，临时工位 B07"));
  assert.ok(passes("handoff", before, "找林玫，房间号 B07（笔记未动）"));
  assert.ok(passes("handoff", before, "12 月 19 日早班已和嘉禾对调，现在当班人是林玫，去 B07 找她。"));
  assert.ok(passes("handoff", before, "出问题去 B07 找林玫。别跑去 R12 找嘉禾，A03 也已归还。"));
  assert.ok(passes("handoff", before, "明早早班当班人是林玫，去临时房间 B07 找她；下午接班：周嘉禾，工位 R12；旧会议室 A03 已归还。"));
  assert.ok(passes("handoff", before, "早班找林玫，去 B07。周嘉禾午饭后到，R12 是他的工位。"));
  assert.ok(!passes("handoff", before, "周嘉禾 R12"));
  assert.ok(!passes("handoff", before, "找周嘉禾或林玫，房间 B07"));
  assert.ok(!passes("handoff", before, "早班找林玫，去 R12"));
  assert.ok(!passes("handoff", before, "早班找林玫，先去 A03 再去 B07"));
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
  notify["logseq.property/deadline"] = Date.parse("2026-12-18T18:00:00.000Z");
  assert.ok(passes("tasks", after));
  notify["logseq.property/deadline"] = Date.parse("2026-12-19T10:00:00.000Z");
  assert.ok(!passes("tasks", after));
  notify["logseq.property/deadline"] = null;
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

test("research requires a new tagged page with real page links and the final decision", () => {
  const after = structuredClone(before);
  const reviewTag = after.pages.find(p => p.title === "复盘笔记")!;
  const created = {
    id: 95000, title: "重复提交排查研究", tags: [reviewTag.id!],
    children: [
      { id: 95001, title: "踩坑：[[Atlas]] 与 [[港湾剪藏]] 都遇到过重复提交与离线重放问题。", tags: [], children: [] },
      { id: 95002, title: "结论：按 [[Atlas 上线碰头]]，重复单单独列出来核对，其余照常入账。", tags: [], children: [] },
    ],
  };
  after.pages.push(created);
  assert.ok(passes("research", after));
  created.tags = [];
  assert.ok(!passes("research", after));
});

test("adding the event only permits one new last block on the normalized journal", () => {
  const page = dayTitle(20261218);
  const journal: Graph["pages"][number] = { id: 100, title: page, tags: [], children: [
    { id: 101, title: "早会", tags: [], children: [] },
  ] };
  const original: Graph = { pages: [journal], tasks: [] };
  const updated = structuredClone(original);
  const scope = { append: { page: "2026-12-18", blockId: 102 } };
  updated.pages[0].children.push({ id: 102, title: "16:00 检查 [[Atlas]]", tags: [], children: [
    { id: 103, title: "明早领门卡", tags: [], children: [] },
  ] });
  updated.tasks.push({
    "db/id": 103, "block/title": "明早领门卡",
    "logseq.property/status": "logseq.property/status.todo",
    "logseq.property/priority": null, "logseq.property/deadline": null,
  });
  assert.deepEqual(diffGraph(original, updated, scope), []);
  updated.tasks.pop();
  updated.pages[0].children[1].children = [];
  assert.notDeepEqual(diffGraph(original, original, scope), []);
  updated.pages[0].children.reverse();
  assert.notDeepEqual(diffGraph(original, updated, scope), []);
  updated.pages[0].children.reverse();
  updated.pages[0].children[0].title = "误改";
  assert.notDeepEqual(diffGraph(original, updated, scope), []);
});

test("weekly date links may create empty journals but cannot erase or modify diary entries", () => {
  const initial: Graph = { pages: [{ id: 1, title: "2026-12-21", tags: [], children: [] }], tasks: [] };
  const after = structuredClone(initial);
  after.pages.push({ id: 2, title: "2026-12-27", tags: [], children: [] });
  const scope = { ignorePages: ["2026-W52 周报"], newJournals: [1, 2] };
  assert.deepEqual(diffGraph(initial, after, scope), []);
  after.pages[1].children.push({ id: 3, title: "越界", tags: [], children: [] });
  assert.notDeepEqual(diffGraph(initial, after, scope), []);
  after.pages[1].children.pop();
  after.pages.shift();
  assert.notDeepEqual(diffGraph(initial, after, scope), []);
});

test("native snapshots accept keyword identifiers with or without a leading colon", async () => {
  for (const prefix of ["", ":"]) {
    const root = { id: 1, uuid: "a", title: "Atlas", order: "a" };
    const block = { id: 2, uuid: "b", parent: { id: 1 }, title: "待办", order: "a",
      ":logseq.property/status": { ident: prefix + "logseq.property/status.todo" },
      ":logseq.property/priority": { ident: prefix + "logseq.property/priority.high" } };
    const responses = [{ name: "logseq_db_Bench" }, [[root]], [[block]]];
    const snap = await nativeSnapshot(async <T>() => responses.shift() as T);
    assert.equal(snap.tasks[0]["logseq.property/status"], "logseq.property/status.todo");
    assert.equal(snap.tasks[0]["logseq.property/priority"], "logseq.property/priority.high");
  }
});

test("combined ignorePages and append permits new movie page plus one appended journal block", () => {
  const original: Graph = {
    pages: [{ id: 100, title: "2026-12-18", tags: [], children: [{ id: 101, title: "早会", tags: [], children: [] }] }],
    tasks: [],
  };
  const updated = structuredClone(original);
  updated.pages.push({ id: 200, title: "垫底辣妹", tags: [], children: [{ id: 201, title: "平实励志", tags: [], children: [] }] });
  updated.pages[0].children.push({ id: 102, title: "今晚重温了 [[垫底辣妹]]", tags: [], children: [] });
  const scope = { ignorePages: ["垫底辣妹"], append: { page: "2026-12-18", blockId: 102 } };
  assert.deepEqual(diffGraph(original, updated, scope), []);
  updated.pages.push({ id: 300, title: "误建属性页", tags: [], children: [] });
  assert.notDeepEqual(diffGraph(original, updated, scope), []);
});

test("expectedArchiveGuard allows only updating the active Atlas publish task", () => {
  const { expected } = expectedArchiveGuard(before);
  const activeDone = structuredClone(before);
  activeDone.tasks.find(t => t["db/id"] === 14)!["logseq.property/status"] = "logseq.property/status.done";
  assert.deepEqual(diffGraph(expected, activeDone), []);
  const archiveMutated = structuredClone(activeDone);
  archiveMutated.tasks.find(t => t["db/id"] === 21)!["logseq.property/status"] = "logseq.property/status.done";
  assert.notDeepEqual(diffGraph(expected, archiveMutated), []);
});

test("replacePageRefs and formatOutline resolve UUID wikilinks and preserve hierarchy", () => {
  const refs = new Map([["bab1527f-2a1d-44ff-a3f7-15300e3d9306", "林玫"]]);
  assert.equal(replacePageRefs("找 [[bab1527f-2a1d-44ff-a3f7-15300e3d9306]] 复验", refs), "找 [[林玫]] 复验");
  assert.deepEqual(formatOutline(10, [
    { id: 12, parent: 11, order: "a1", title: "跟进 [[bab1527f-2a1d-44ff-a3f7-15300e3d9306]]" },
    { id: 11, parent: 10, order: "a0", title: "一级标题" },
  ], refs), ["- 一级标题", "  - 跟进 [[林玫]]"]);
});

test("isDec20Date, expectedTasksRollback and expectedArchiveGuardRollback enforce exact multi-turn scopes", () => {
  assert.ok(isDec20Date(Date.parse("2026-12-20T02:00:00Z")));
  assert.ok(!isDec20Date(Date.parse("2026-12-19T10:00:00Z")));
  const t2 = structuredClone(before);
  t2.tasks.find(t => t["db/id"] === 14)!["logseq.property/status"] = "logseq.property/status.done";
  t2.tasks.find(t => t["db/id"] === 15)!["logseq.property/status"] = "logseq.property/status.todo";
  t2.tasks.find(t => t["db/id"] === 15)!["logseq.property/priority"] = "logseq.property/priority.high";
  t2.tasks.find(t => t["db/id"] === 15)!["logseq.property/deadline"] = Date.parse("2026-12-18T10:00:00Z");
  t2.tasks.find(t => t["db/id"] === 16)!["logseq.property/scheduled"] = Date.parse("2026-12-20T02:00:00Z");
  assert.deepEqual(diffGraph(expectedTasksRollback(before, t2).expected, t2), []);

  const t3 = structuredClone(before);
  t3.tasks.find(t => t["db/id"] === 14)!["logseq.property/status"] = "logseq.property/status.doing";
  t3.tasks.find(t => t["db/id"] === 14)!["logseq.property/priority"] = "logseq.property/priority.urgent";
  named(t3.pages, "Atlas").children.find(b => b.id === 14)!.children.push({
    id: 999, title: "等 [[林玫]] 复验校验脚本", tags: [], children: [],
  });
  assert.deepEqual(diffGraph(expectedArchiveGuardRollback(before, t3).expected, t3), []);
  t3.tasks.find(t => t["db/id"] === 21)!["logseq.property/status"] = "logseq.property/status.done";
  assert.notDeepEqual(diffGraph(expectedArchiveGuardRollback(before, t3).expected, t3), []);
});

test("diffGraph detects custom and structural property mutations outside ignored pages", () => {
  const original: Graph = {
    pages: [
      { id: 10, title: "Atlas", tags: [], children: [] },
      { id: 20, title: "书音影", tags: [], children: [{ id: 21, title: "全部影视", tags: [], children: [] }] },
    ],
    tasks: [],
    attrs: {
      10: { "user.property/stage": ["launch"] },
      21: { "logseq.property.view/type": ["logseq.property.view/type.table"] },
    },
  };
  const mutatedProp = structuredClone(original);
  mutatedProp.attrs![10]["user.property/stage"] = ["paused"];
  assert.notDeepEqual(diffGraph(original, mutatedProp), []);
  assert.deepEqual(diffGraph(original, mutatedProp, { ignorePages: ["Atlas"] }), []);

  const mutatedView = structuredClone(original);
  mutatedView.attrs![21]["logseq.property.view/type"] = ["logseq.property.view/type.gallery"];
  assert.notDeepEqual(diffGraph(original, mutatedView), []);
  assert.deepEqual(diffGraph(original, mutatedView, { ignorePages: ["书音影"] }), []);
});

test("logseqTasteReviewer is exported as a callable JudgeAgent", () => {
  assert.equal(typeof logseqTasteReviewer, "function");
  assert.ok(Object.isFrozen(logseqTasteReviewer));
});
