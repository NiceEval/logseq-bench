import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const repo = resolve(process.cwd(), "../logseq");
export const cli = pathToFileURL(resolve(repo, "static/logseq-cli.js"));
export const worker = pathToFileURL(resolve(repo, "static/db-worker-node.js"));
export const skillDir = "../logseq/.agents/skills/logseq-cli";
export const skillFile = pathToFileURL(resolve(skillDir, "SKILL.md"));
const cliBytes = readFileSync(cli);
const workerBytes = readFileSync(worker);
const revision = cliBytes.toString().match(/\brevision(?:\$\d+)?\s*=\s*[`'"]([^`'"]+)['"`]/)?.[1];
if (!revision || !workerBytes.subarray(0, 512).includes(revision)) {
  throw new Error("Build static/logseq-cli.js and static/db-worker-node.js at the same revision");
}
export const runtime = {
  revision,
  cli: createHash("sha256").update(cliBytes).digest("hex"),
  worker: createHash("sha256").update(workerBytes).digest("hex"),
};
