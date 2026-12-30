import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { shell } from "niceeval/sandbox";
import { desktopSandbox } from "../../src/agent.ts";
import { graphFlags } from "../../src/graph.ts";
import { codexVersion } from "../../src/installation.ts";
import { current, modelConfig } from "../../src/runtime.ts";

const { sandbox, runtime } = desktopSandbox(current);

export default defineExperiment({
  description: "跟踪 Logseq 2.0.4 CLI 对内部属性（block/alias、block/link、view/*）的能力支持",
  adapter: codexAgent({
    version: codexVersion,
    configFile: "evals/codex.toml",
    before: [shell("cmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md")],
    skills: [],
  }),
  ...modelConfig,
  attempts: 1,
  evals: ["capabilities/"],
  flags: { ...runtime, ...graphFlags, skill: true, target: current, codexVersion },
  sandbox,
});
