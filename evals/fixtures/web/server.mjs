import http from "node:http";

const pages = {
  "/martinfowler/patterns-of-distributed-systems": {
    title: "Catalog of Patterns of Distributed Systems",
    body: `<h1>Catalog of Patterns of Distributed Systems</h1>
<p>By Unmesh Joshi, published on martinfowler.com. A curated catalog of architectural patterns used to build reliable distributed data systems.</p>
<ul>
  <li><strong>Idempotent Receiver</strong>: Assign a unique client-generated identifier to requests so servers can safely deduplicate retries after network timeouts.</li>
  <li><strong>Write-Ahead Log (WAL)</strong>: Persist state changes sequentially before applying them in memory for crash recovery.</li>
  <li><strong>Quorum &amp; Replicated Log</strong>: Coordinate state across nodes despite partial failures.</li>
</ul>`,
  },
  "/video/local-first-past-present-future": {
    title: "The past, present, and future of local-first - Martin Kleppmann (Local-First Conf)",
    body: `<h1>The past, present, and future of local-first - Martin Kleppmann (Local-First Conf)</h1>
<p>Conference keynote video by Martin Kleppmann at Local-First Conf covering local-first software, CRDTs, sync engines, and offline-first collaboration.</p>
<p>Key topics: storing primary data locally for instant responsiveness and user ownership, syncing changes in the background with CRDTs, and handling concurrent edits cleanly.</p>`,
  },
  "/jepsen/consistency": {
    title: "Consistency Models - Jepsen",
    body: `<h1>Consistency Models - Jepsen</h1>
<p>A visual map and reference guide to distributed consistency models maintained by Jepsen (Kyle Kingsbury).</p>
<p>Explains strict serializability, linearizability, sequential consistency, causal consistency, snapshot isolation, and read committed anomalies across distributed databases.</p>`,
  },
  "/podcast/bytetalk-logseq-tienson": {
    title: "7. 跟 Logseq 的创造者天生聊聊 Logseq 的故事 - ByteTalk",
    body: `<h1>7. 跟 Logseq 的创造者天生聊聊 Logseq 的故事 - ByteTalk</h1>
<p>播客单集（ByteTalk 第 7 期）：邀请 Logseq 创始人天生（Tienson）聊本地优先（local-first）知识管理软件的设计理念、双链大纲与数据库演进、以及开源社区构建。</p>`,
  },
};

const port = Number(process.argv[2] ?? 18421);
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname.replace(/\/+$/, "") || "/";
  if (pathname === "/health") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("ok");
    return;
  }
  const page = pages[pathname];
  if (!page) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${page.title}</title>
  <meta property="og:title" content="${page.title}" />
</head>
<body>${page.body}</body>
</html>`);
});

server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`READY:${port}\n`);
});
