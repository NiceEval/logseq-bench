import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractFile } from "@electron/asar";
import { compactDatabase, current, keytarFiles, lui, nativeBundle, releaseFiles, releases, type Release } from "./runtime.ts";

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const valid = (file: URL, digest: string) => existsSync(file) && sha256(readFileSync(file)) === digest;

// Explicit opt-in only (--sync-local): never silently overwrite the checked-in fixture during dev/build/bench.
function syncLocalGraph() {
  const localDir = resolve(homedir(), "logseq/graphs/LogseqBench");
  const cli = fileURLToPath(releaseFiles(current).cli);
  const target = fileURLToPath(releaseFiles(current).database);
  if (!existsSync(localDir) || !existsSync(cli) || !existsSync(target)) return;
  const tmp = "/tmp/logseq-bench-sync.sqlite";
  try {
    execFileSync(process.execPath, [
      cli, "graph", "export", "--type", "sqlite", "--file", tmp,
      "--graph", "LogseqBench", "--root-dir", resolve(homedir(), "logseq"), "--output", "json",
    ], { stdio: "ignore", timeout: 15_000 });
    const exported = readFileSync(tmp);
    const currentBytes = readFileSync(target);
    if (sha256(exported) !== sha256(currentBytes)) {
      writeFileSync(target, exported);
      console.log("Synced local LogseqBench edits into evals/fixtures/bench.sqlite");
    }
  } catch {
    // Ignore when local LogseqBench is not running or inaccessible.
  } finally {
    rmSync(tmp, { force: true });
  }
}

// Compact bench.sqlite via EDN round-trip into .niceeval-runtime/bench-compact.sqlite (~2.9MB vs ~48MB)
// so cloud sandbox uploads finish in seconds instead of minutes.
function prepareCompactGraph() {
  const cli = fileURLToPath(releaseFiles(current).cli);
  const source = fileURLToPath(releaseFiles(current).database);
  const compact = fileURLToPath(compactDatabase);
  const stamp = compact + ".sha256";
  if (!existsSync(cli) || !existsSync(source)) return;
  const sourceDigest = sha256(readFileSync(source));
  if (existsSync(compact) && existsSync(stamp) && readFileSync(stamp, "utf8") === sourceDigest) return;
  const tmpDir = mkdtempSync("/tmp/logseq-bench-compact-");
  const stopGraph = (graph: string) => {
    try {
      execFileSync(process.execPath, [
        cli, "server", "stop", "--graph", graph, "--root-dir", tmpDir, "--output", "json",
      ], { stdio: "ignore", timeout: 15_000 });
    } catch {
      // Ignore if worker was not started or already exited.
    }
  };
  try {
    mkdirSync(resolve(tmpDir, "graphs/Src"), { recursive: true });
    writeFileSync(resolve(tmpDir, "graphs/Src/db.sqlite"), readFileSync(source));
    const edn = resolve(tmpDir, "graph.edn");
    const outSqlite = resolve(tmpDir, "out.sqlite");
    execFileSync(process.execPath, [
      cli, "graph", "export", "--type", "edn", "--file", edn,
      "--graph", "Src", "--root-dir", tmpDir, "--output", "json",
    ], { stdio: "ignore", timeout: 60_000 });
    stopGraph("Src");
    execFileSync(process.execPath, [
      cli, "graph", "import", "--type", "edn", "--input", edn,
      "--graph", "Out", "--root-dir", tmpDir, "--timeout-ms", "180000", "--output", "json",
    ], { stdio: "ignore", timeout: 180_000 });
    execFileSync(process.execPath, [
      cli, "graph", "export", "--type", "sqlite", "--file", outSqlite,
      "--graph", "Out", "--root-dir", tmpDir, "--output", "json",
    ], { stdio: "ignore", timeout: 60_000 });
    stopGraph("Out");
    mkdirSync(resolve(compact, ".."), { recursive: true });
    writeFileSync(compact, readFileSync(outSqlite));
    writeFileSync(stamp, sourceDigest);
    console.log("Compacted bench.sqlite -> .niceeval-runtime/bench-compact.sqlite");
  } finally {
    stopGraph("Src");
    stopGraph("Out");
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

// Releases publish only the checked-in fixture. Local desktop sync requires explicit --sync-local.
if (process.env.LOGSEQ_BENCH_RELEASE !== "1" && process.argv.includes("--sync-local")) {
  syncLocalGraph();
}

const { graphFlags } = await import("./graph.ts");
const { publish } = await import("./publish.ts");
function save(file: URL, bytes: Buffer, digest: string) {
  if (sha256(bytes) !== digest) throw new Error("Checksum mismatch for " + file);
  mkdirSync(new URL(".", file), { recursive: true });
  writeFileSync(file, bytes);
}

const graphOutput = new URL("../site/public/graph/", import.meta.url);
const stamp = new URL("published.sha256", releaseFiles(current).cli);
const fingerprint = sha256(Buffer.concat([
  readFileSync(new URL("./publish.ts", import.meta.url)),
  readFileSync(new URL("./publish-search.js", import.meta.url)),
  Buffer.from(graphFlags.fixtureDigest + releaseFiles(current).runtime.archive),
]));
const needsPublish = process.argv.includes("--publish") && (
  !existsSync(stamp) || readFileSync(stamp, "utf8") !== fingerprint ||
  !["index.html", "static/js/main.js", "static/js/db-worker.js", "static/css/style.css"]
    .every(path => existsSync(new URL(path, graphOutput)))
);
const publishArchive = new URL("app.asar", releaseFiles(current).cli);
const publishDigest = "d7f8d69ca94eb2ed386012f3ec55c71fd0d21eb5cbd053d0bd5271db42c304ae";

function prepareRelease(version: Release) {
  const { cli, worker, runtime, releaseUrl, skillFile, linuxKeytar } = releaseFiles(version);
  const native = Object.entries(keytarFiles);
  const extractPublish = version === current && needsPublish && !valid(publishArchive, publishDigest);
  if (!extractPublish && valid(cli, runtime.cli) && valid(worker, runtime.worker) && valid(skillFile, runtime.skillDigest)
    && native.every(([path, sum]) => valid(new URL(path, linuxKeytar), sum))) return;
  const base = "/tmp/agent-runs/logseq-bench";
  mkdirSync(base, { recursive: true });
  const cwd = mkdtempSync(base + "/download-");
  try {
    console.log("Downloading", releaseUrl);
    execFileSync("curl", ["-fsSL", "--retry", "3", "--max-time", "180", releaseUrl, "-o", "app.zip"], { cwd });
    if (sha256(readFileSync(cwd + "/app.zip")) !== runtime.archive) throw new Error("Logseq archive checksum mismatch");
    const skill = "resources/.agents/skills/logseq-cli/SKILL.md";
    const keytar = "resources/app.asar.unpacked/node_modules/keytar/";
    execFileSync("unzip", ["-q", "app.zip", "resources/app.asar", skill, ...native.map(([path]) => keytar + path)], { cwd });
    const asar = cwd + "/resources/app.asar";
    if (extractPublish) save(publishArchive, readFileSync(asar), publishDigest);
    save(cli, extractFile(asar, "js/logseq-cli.js"), runtime.cli);
    save(worker, extractFile(asar, "js/db-worker-node.js"), runtime.worker);
    save(skillFile, readFileSync(cwd + "/" + skill), runtime.skillDigest);
    for (const [path, sum] of native) save(new URL(path, linuxKeytar), readFileSync(cwd + "/" + keytar + path), sum);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

// The worker eagerly loads keytar 7.9.0 even for offline graphs.
function prepareHost(version: Release) {
  const { cli, linuxKeytar } = releaseFiles(version);
  writeFileSync(new URL("package.json", cli), '{"type":"commonjs"}\n');
  for (const [path, sum] of Object.entries(keytarFiles)) {
    const target = new URL("node_modules/keytar/" + path, cli);
    if (process.platform === "darwin" && path.endsWith(".node")) {
      const digest = process.arch === "arm64"
        ? "6c32c41c0e5a9e546616607b0383eada5bb646d0164324f20baab59d5b7963fa"
        : "62a94162e3108f55f287764ebcdec0c735988487b79f45da4172826f0decbc96";
      if (valid(target, digest)) continue;
      const url = `https://github.com/atom/node-keytar/releases/download/v7.9.0/keytar-v7.9.0-napi-v3-darwin-${process.arch}.tar.gz`;
      const input = execFileSync("curl", ["-fsSL", "--retry", "3", "--max-time", "60", url]);
      save(target, execFileSync("tar", ["xOzf", "-", path], { input }), digest);
    } else if (!valid(target, sum)) {
      save(target, readFileSync(new URL(path, linuxKeytar)), sum);
    }
  }
}

function prepareLui() {
  if (valid(nativeBundle, lui.tarDigest)) return;
  const endpoint = `repos/logseq/logseq/actions/artifacts/${lui.artifact}/zip`;
  const maxBuffer = 128 * 1024 * 1024;
  const input = execFileSync("gh", ["api", endpoint], { maxBuffer, timeout: 180_000 });
  if (sha256(input) !== lui.archive) throw new Error("LUI Actions artifact checksum mismatch");
  const base = "/tmp/agent-runs/logseq-bench";
  mkdirSync(base, { recursive: true });
  const cwd = mkdtempSync(base + "/artifact-");
  try {
    writeFileSync(cwd + "/lui.zip", input);
    const tar = execFileSync("unzip", ["-p", "lui.zip", lui.tar], { cwd, maxBuffer });
    save(nativeBundle, tar, lui.tarDigest);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv.includes("--lui")) {
  prepareLui();
} else {
  const versions: Release[] = process.argv.includes("--versions") ? (Object.keys(releases) as Release[]) : [current];
  for (const version of versions) {
    prepareRelease(version);
    prepareHost(version);
  }
  if (process.env.LOGSEQ_BENCH_RELEASE !== "1" && !process.argv.includes("--publish")) {
    prepareCompactGraph();
  }
  if (needsPublish) {
    mkdirSync("/tmp/agent-runs/logseq-bench", { recursive: true });
    await publish(fileURLToPath(publishArchive));
    writeFileSync(stamp, fingerprint);
  }
}
