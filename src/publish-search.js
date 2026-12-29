// Injected into the classic Publish worker. Keep this function self-contained.
export function publishSearchCache(scope, release) {
  const url = new URL(scope.location.href);
  const snapshot = url.searchParams.get("snapshot");
  const version = `v1:${release}:${snapshot}`;
  const key = new URL("bench-search", url).href;

  async function checksum(bytes) {
    const hash = await scope.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  }

  async function storage() {
    if (!/^[a-f0-9]{64}$/.test(snapshot) || !scope.crypto?.subtle) return;
    return scope.caches?.open("logseq-bench-search");
  }

  async function open(sqlite, openDatabase) {
    let db;
    try {
      const cache = await storage();
      const hit = await cache?.match(key);
      if (hit?.headers.get("x-snapshot") === version) {
        const bytes = await hit.arrayBuffer();
        if (await checksum(bytes) === hit.headers.get("x-sha256")) {
          // Leave the normal path untouched even if SQLite rejects the copy.
          const path = "/bench-cached-search.sqlite";
          sqlite.capi.sqlite3_js_posix_create_file(path, bytes);
          db = openDatabase(path);
          // Match Logseq's exclusive locking before the first read of a WAL database.
          db.exec("PRAGMA locking_mode=exclusive");
          if (db.selectValue("PRAGMA user_version") === 6 && db.selectValue("SELECT 1 FROM blocks_fts LIMIT 1")) {
            return db;
          }
        }
      }
    } catch {
      // A blocked cache or unreadable database must not prevent startup.
    }
    db?.close();
    return openDatabase("/search-db.sqlite");
  }

  async function save(sqlite, db) {
    try {
      const cache = await storage();
      if (!cache) return;
      const bytes = sqlite.capi.sqlite3_js_db_export(db.pointer);
      await cache.put(key, new Response(bytes, {
        headers: { "x-snapshot": version, "x-sha256": await checksum(bytes) },
      }));
    } catch {
      // The active index remains usable when storage is denied or full.
    }
  }

  return { open, save };
}
