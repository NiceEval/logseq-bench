import assert from "node:assert/strict";
import test from "node:test";
import { publishSearchCache } from "../src/publish-search.js";

const fresh = "/search-db.sqlite";
const restored = "/bench-cached-search.sqlite";
const sqlite = { capi: {
  sqlite3_js_db_export: () => new Uint8Array([1, 2, 3]),
  sqlite3_js_posix_create_file: (_path: string, bytes: ArrayBuffer) => {
    assert.deepEqual([...new Uint8Array(bytes)], [1, 2, 3]);
  },
} };

function openDatabase(path: string) {
  let locked = false;
  return {
    path,
    exec(sql: string) { locked = sql === "PRAGMA locking_mode=exclusive"; },
    selectValue(sql: string) {
      assert.ok(locked, "WAL needs an exclusive lock before reading");
      return sql === "PRAGMA user_version" ? 6 : 1;
    },
    close() {},
  };
}

function fixture() {
  const entries = new Map<string, Response>();
  const storage = {
    match: (key: string) => entries.get(key)?.clone(),
    put: (key: string, value: Response) => entries.set(key, value),
  };
  function worker(digest = "a".repeat(64), release = "2.0.4") {
    const href = "https://example.org/graph/static/js/db-worker.js?snapshot=" + digest;
    return publishSearchCache({ location: { href }, crypto, caches: { open: () => storage } }, release);
  }
  return { worker, storage, entries };
}

test("Publish reuses a complete index only for the same fixture and runtime", async () => {
  const { worker, entries } = fixture();
  const original = await worker().open(sqlite, openDatabase);
  assert.equal(original.path, fresh);
  await worker().save(sqlite, original);
  assert.equal((await worker().open(sqlite, openDatabase)).path, restored);
  assert.equal((await worker(undefined, "next").open(sqlite, openDatabase)).path, fresh);
  const updated = worker("b".repeat(64));
  assert.equal((await updated.open(sqlite, openDatabase)).path, fresh);
  await updated.save(sqlite, original);
  assert.equal(entries.size, 1);
  assert.equal((await worker().open(sqlite, openDatabase)).path, fresh);
});

test("Publish falls back on invalid SQLite, corrupted bytes and denied storage", async () => {
  const { worker, entries, storage } = fixture();
  await worker().save(sqlite, openDatabase(fresh));
  let closed = false;
  const rejected = await worker().open(sqlite, (path: string) => ({
    path, exec() { throw new Error("cannot open"); }, close() { closed = true; },
  }));
  assert.equal(rejected.path, fresh);
  assert.ok(closed);
  const [[key, entry]] = entries;
  entries.set(key, new Response("damaged", { headers: entry.headers }));
  let imported = false;
  const corrupted = await worker().open({ capi: {
    sqlite3_js_posix_create_file() { imported = true; },
  } }, openDatabase);
  assert.equal(corrupted.path, fresh);
  assert.equal(imported, false);
  storage.match = storage.put = () => { throw new Error("blocked"); };
  assert.equal((await worker().open(sqlite, openDatabase)).path, fresh);
  await worker().save(sqlite, openDatabase(fresh));
  assert.equal(entries.size, 1);
});
