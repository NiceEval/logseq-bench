import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { dockerSandbox, shell, uploadFile } from "niceeval/sandbox";
import { cli, worker, runtime } from "./runtime.ts";

const sandbox = dockerSandbox({
  source: { type: "image", image: "node:26.15.1-bookworm" },
})
  .before(shell({ id: "runtime-dir", user: "root", command: "mkdir -p /opt/logseq" }))
  .before(uploadFile({ id: "logseq-cli", source: cli, to: "/opt/logseq/logseq-cli.js" }))
  .before(uploadFile({ id: "logseq-worker", source: worker, to: "/opt/logseq/db-worker-node.js" }))
  .before(shell({
    id: "install-logseq",
    user: "root",
    command: [
      "set -eu",
      "printf '%s\\n' '#!/bin/sh' 'exec node /opt/logseq/logseq-cli.js \"$@\"' > /usr/local/bin/logseq",
      "chmod 755 /usr/local/bin/logseq",
      "logseq --version",
    ].join("\n"),
  }));

export function experiment(skill: boolean) {
  return defineExperiment({
    adapter: codexAgent({
      version: "0.178.0",
      configFile: "evals/codex.toml",
      before: [shell(skill
        ? "test -s .agents/skills/logseq-cli/SKILL.md"
        : "test ! -e .agents/skills/logseq-cli")],
      skills: skill ? [{ kind: "local", path: "../logseq/.agents/skills/logseq-cli" }] : [],
    }),
    model: "gpt-6.3-astra",
    reasoningEffort: "medium",
    attempts: 1,
    evals: ["pilot/"],
    flags: { ...runtime, skill },
    sandbox,
  });
}
