import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { graphFlags } from "./graph.ts";

const repoRoot = existsSync(resolve("niceeval.config.ts")) ? resolve(".") : resolve("..");

// From GitHub's release asset digest and its extracted JS/Skill files.
export const releases = {
  "2.0.3": {
    revision: "948163b",
    archive: "7ddcd94ab916101a6c5552c412a1868a1da5e4a296a0a4ae38280b8030136fc5",
    cli: "89c9717d5e2c984089c4caedf5ecb456204f6e594941198fea3396256d7447cb",
    worker: "acddaa246fe7cb9f75dcc24a545b861a2cf5532ec3e9911d5bab37de181bbe0b",
    skillDigest: "a55c5ee2d19a85a5956ec774ff0fa95ad62bb5e658ac21c0289df0acf1925e77",
  },
  "2.0.4": {
    revision: "4b57ff4",
    archive: "1d21cc4e15040813eb300f1e6be8a187561621a63fd7d9851b4e5763d145f39a",
    cli: "741a20431e25a3bf952f0a2fdc23ebfe0136b8e7f90a2ce2e84cd1e4ea3a1df1",
    worker: "86252d3189d949a484f06eb8ab0bd3d988cf7884c82cb0739009547b96f6d572",
    skillDigest: "a55c5ee2d19a85a5956ec774ff0fa95ad62bb5e658ac21c0289df0acf1925e77",
  },
};
export type Release = keyof typeof releases;
export const current = "2.0.4";
export const modelConfig = { model: "gpt-6.3-astra", reasoningEffort: "medium" } as const;
export const lui = {
  revision: "5d28a27",
  commit: "5d28a2713d585af63617a238cc5201deffbd4dd8",
  run: "52321578661",
  artifact: "18060008667",
  archive: "bc703b5a11d59443e04c9bd349731be786cb5e7750a140d46e41781f7fa54181",
  tar: "Logseq-linux-x64-native-non-release-2.0.4-1798470282.tar.gz",
  tarDigest: "0eea2986091df38d8b8a0f28c04f0c54c5b301ba6762de014f500bc629bf52bb",
  worker: "3fc0287e8f66881b27a34809d27c7e0380c77bec6784b8ba401e43c5ee4b3ae0",
};
export const nativeBundle = pathToFileURL(resolve(repoRoot, ".niceeval-runtime", lui.commit, lui.tar));
export const luiCli = {
  ...lui,
  cliRevision: "00e88bb",
  cli: "f99d036f4b91fd4b43e7e1b8abdaf8a550991777f015967f9cdc3f323b25feee",
  skillDigest: "6b406e99fc8e840d42b9750d1c88363f097b5f37b2767e130ea144f46f3ee486",
};
export const benchDatabase = pathToFileURL(resolve(repoRoot, "evals/fixtures/bench.sqlite"));
export const compactDatabase = pathToFileURL(resolve(repoRoot, ".niceeval-runtime", "bench-compact.sqlite"));

export function nativeCliFiles() {
  const root = `.niceeval-runtime/${lui.commit}`;
  const skillDir = `${root}/.agents/skills/logseq-cli`;
  return {
    runtime: luiCli,
    cli: pathToFileURL(resolve(repoRoot, root, "logseq-cli.js")),
    skillDir,
    skillFile: pathToFileURL(resolve(repoRoot, skillDir, "SKILL.md")),
    linuxKeytar: releaseFiles(current).linuxKeytar,
  };
}

export function releaseFiles(release: Release) {
  const root = `.niceeval-runtime/${release}`;
  const skillDir = `${root}/.agents/skills/logseq-cli`;
  return {
    runtime: { release, ...releases[release] },
    releaseUrl: `https://github.com/logseq/logseq/releases/download/${release}/Logseq-linux-x86_64-${release}.zip`,
    database: benchDatabase,
    cli: pathToFileURL(resolve(root, "logseq-cli.js")),
    worker: pathToFileURL(resolve(root, "db-worker-node.js")),
    skillDir,
    skillFile: pathToFileURL(resolve(skillDir, "SKILL.md")),
    linuxKeytar: pathToFileURL(resolve(root, "linux-keytar") + "/"),
  };
}

export const keytarFiles = {
  "lib/keytar.js": "e858194902d632e217b60b913829865749568fd43aee2d65bf7ffcefd7b1d6ae",
  "package.json": "01669e30d6ab8090eec8461ebbce8d65828e0e9b182021b603ad42e87820027c",
  "build/Release/keytar.node": "0700016bcd761cbe02d275f2046c7cc42f39f730a50d66e3d3307aa9d413373a",
};
