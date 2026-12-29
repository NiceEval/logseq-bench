import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { shell } from "niceeval/sandbox";
import { desktopSandbox } from "../src/agent.ts";
import { graphFlags } from "../src/graph.ts";
import { codexVersion } from "../src/installation.ts";
import { current, modelConfig } from "../src/runtime.ts";

const { sandbox, runtime, skillDir } = desktopSandbox(current);

export default defineExperiment({
  adapter: codexAgent({
    version: codexVersion,
    configFile: "evals/codex.toml",
    before: [shell("cmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md")],
    skills: [{ kind: "local", path: skillDir }],
  }),
  ...modelConfig,
  attempts: 1,
  evals: ["installation"],
  sandboxCache: { before: "bypass" },
  flags: { ...runtime, ...graphFlags, skill: true, target: current, codexVersion },
  sandbox,
});
