import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// From GitHub's release asset digest and its extracted JS/Skill files.
export const runtime = {
  release: "2.0.4",
  revision: "4b57ff4",
  archive: "1d21cc4e15040813eb300f1e6be8a187561621a63fd7d9851b4e5763d145f39a",
  cli: "741a20431e25a3bf952f0a2fdc23ebfe0136b8e7f90a2ce2e84cd1e4ea3a1df1",
  worker: "86252d3189d949a484f06eb8ab0bd3d988cf7884c82cb0739009547b96f6d572",
  skillDigest: "a55c5ee2d19a85a5956ec774ff0fa95ad62bb5e658ac21c0289df0acf1925e77",
};
export const releaseUrl = `https://github.com/logseq/logseq/releases/download/${runtime.release}/Logseq-linux-x86_64-${runtime.release}.zip`;
const root = `.niceeval-runtime/${runtime.release}`;
export const cli = pathToFileURL(resolve(root, "logseq-cli.js"));
export const worker = pathToFileURL(resolve(root, "db-worker-node.js"));
export const skillDir = `${root}/.agents/skills/logseq-cli`;
export const skillFile = pathToFileURL(resolve(skillDir, "SKILL.md"));
export const linuxKeytar = pathToFileURL(resolve(root, "linux-keytar") + "/");
export const keytarFiles = {
  "lib/keytar.js": "e858194902d632e217b60b913829865749568fd43aee2d65bf7ffcefd7b1d6ae",
  "package.json": "01669e30d6ab8090eec8461ebbce8d65828e0e9b182021b603ad42e87820027c",
  "build/Release/keytar.node": "0700016bcd761cbe02d275f2046c7cc42f39f730a50d66e3d3307aa9d413373a",
};
