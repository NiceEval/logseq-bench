import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { changeFrequency, instaboxSandbox, shell, uploadFile } from "niceeval/sandbox";
import { cli, worker, runtime, skillDir, skillFile } from "./runtime.ts";
import { codexVersion, installLogseq, installTools } from "./installation.ts";

const sandbox = instaboxSandbox({
  templateId: "minimal",
  spec: "instabox-small",
  lifetimeMs: 15 * 60_000,
})
  .before(shell({
    id: "install-node-and-codex",
    user: "root",
    changeFrequency: changeFrequency.rare,
    command: installTools,
  }))
  .before(uploadFile({ id: "logseq-cli", source: cli, to: "/tmp/logseq-cli.js" }))
  .before(uploadFile({ id: "logseq-worker", source: worker, to: "/tmp/db-worker-node.js" }))
  .before(uploadFile({ id: "logseq-skill", source: skillFile, to: "/tmp/logseq-skill.md" }))
  .before(shell({ id: "install-logseq", user: "root", command: installLogseq }));

export function experiment(skill: boolean) {
  return defineExperiment({
    adapter: codexAgent({
      version: codexVersion,
      configFile: "evals/codex.toml",
      before: [shell(skill
        ? "cmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md"
        : "test ! -e .agents/skills/logseq-cli")],
      skills: skill ? [{ kind: "local", path: skillDir }] : [],
    }),
    model: "gpt-6.3-astra",
    reasoningEffort: "medium",
    attempts: 1,
    evals: ["pilot/"],
    flags: { ...runtime, skill },
    sandbox,
  });
}
