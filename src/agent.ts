import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { changeFrequency, instaboxSandbox, shell, uploadDirectory, uploadFile } from "niceeval/sandbox";
import { current, lui, nativeBundle, releaseFiles, type Release } from "./runtime.ts";
import { codexVersion, installLogseq, installNative, installTools } from "./installation.ts";
import { graphFlags } from "./graph.ts";

const base = instaboxSandbox({
  templateId: "minimal",
  spec: "instabox-small",
  lifetimeMs: 15 * 60_000,
})
  .before(shell({
    id: "install-node-and-codex",
    user: "root",
    changeFrequency: changeFrequency.rare,
    command: installTools,
  }));

function desktop(release: Release) {
  const { cli, database, worker, linuxKeytar, skillFile, skillDir, runtime } = releaseFiles(release);
  const sandbox = base
    .before(uploadFile({ id: "shared-graph", source: database, to: "/tmp/personal.sqlite" }))
    .before(uploadFile({ id: "logseq-cli", source: cli, to: "/tmp/logseq-cli.js" }))
    .before(uploadFile({ id: "logseq-skill", source: skillFile, to: "/tmp/logseq-skill.md" }))
    .before(uploadFile({ id: "logseq-worker", source: worker, to: "/tmp/db-worker-node.js" }))
    .before(uploadDirectory({ id: "logseq-keytar", source: linuxKeytar, to: "/tmp/logseq-keytar" }))
    .before(shell({ id: "install-logseq", user: "root", command: installLogseq(release) }));
  return { sandbox, runtime, skillDir };
}

function nativeDesktop() {
  const sandbox = base
    .before(uploadFile({ id: "lui-linux", source: nativeBundle, to: "/tmp/lui.tar.gz" }))
    .before(uploadDirectory({ id: "vault-source", source: new URL("../evals/fixtures/", import.meta.url),
      to: "/tmp/initial/evals/fixtures" }))
    .before(uploadFile({ id: "native-seed", source: new URL("./populate.ts", import.meta.url),
      to: "/tmp/initial/src/populate.ts" }))
    .before(shell({ id: "install-native", user: "root", command: installNative }));
  return { sandbox, runtime: lui, skillDir: undefined };
}

export function experiment(skill: boolean, evals = ["pilot/"], target: Release | "lui" = current) {
  const { sandbox, runtime, skillDir } = target === "lui" ? nativeDesktop() : desktop(target);
  if (skill && !skillDir) throw new Error("The Node CLI Skill is not a native LUI Skill");
  return defineExperiment({
    adapter: codexAgent({
      version: codexVersion,
      configFile: "evals/codex.toml",
      before: [shell(skill
        ? "cmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md"
        : "test ! -e .agents/skills/logseq-cli")],
      skills: skill && skillDir ? [{ kind: "local", path: skillDir }] : [],
    }),
    model: "gpt-6.3-astra",
    reasoningEffort: "medium",
    attempts: 1,
    evals,
    sandboxCache: { before: "bypass" },
    flags: { ...runtime, ...graphFlags, skill, target, codexVersion },
    sandbox,
  });
}
