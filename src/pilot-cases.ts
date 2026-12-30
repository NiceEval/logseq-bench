import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { discoverProjectEvals } from "niceeval/inspection/host";

function findProjectRoot(): string {
  if (existsSync(resolve("niceeval.config.ts"))) return resolve(".");
  if (existsSync(resolve("..", "niceeval.config.ts"))) return resolve("..");
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(resolve(dir, "niceeval.config.ts"))) return dir;
    dir = dirname(dir);
  }
  return resolve(".");
}

export const projectRoot = findProjectRoot();

// Discover pilot case IDs via NiceEval's static project discovery API so eval definitions stay the single source of truth.
export async function listPilotCases(root = projectRoot): Promise<string[]> {
  const discovered = await discoverProjectEvals({ cwd: root, prefix: "pilot" });
  return discovered.map(entry => entry.evalId.slice("pilot/".length));
}

export const pilotCases: readonly string[] = await listPilotCases();
