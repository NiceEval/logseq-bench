import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { extractFile } from "@electron/asar";
import { cli, keytarFiles, linuxKeytar, releaseUrl, runtime, skillFile, worker } from "./runtime.ts";

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const valid = (file: URL, digest: string) => existsSync(file) && sha256(readFileSync(file)) === digest;
function save(file: URL, bytes: Buffer, digest: string) {
  if (sha256(bytes) !== digest) throw new Error("Checksum mismatch for " + file);
  mkdirSync(new URL(".", file), { recursive: true });
  writeFileSync(file, bytes);
}

function prepareRelease() {
  const native = Object.entries(keytarFiles);
  if (valid(cli, runtime.cli) && valid(worker, runtime.worker) && valid(skillFile, runtime.skillDigest)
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
    save(cli, extractFile(asar, "js/logseq-cli.js"), runtime.cli);
    save(worker, extractFile(asar, "js/db-worker-node.js"), runtime.worker);
    save(skillFile, readFileSync(cwd + "/" + skill), runtime.skillDigest);
    for (const [path, sum] of native) save(new URL(path, linuxKeytar), readFileSync(cwd + "/" + keytar + path), sum);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

// The worker eagerly loads keytar 7.9.0 even for offline graphs.
function prepareHost() {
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

prepareRelease();
prepareHost();
