import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { shell } from "niceeval/sandbox";
import { nativeSandbox } from "../../src/agent.ts";
import { graphFlags } from "../../src/graph.ts";
import { codexVersion } from "../../src/installation.ts";
import { modelConfig } from "../../src/runtime.ts";

const { sandbox, runtime } = nativeSandbox();

export default defineExperiment({
  description: "跟踪 LUI CLI（00e88bb）对内部属性（block/alias、block/link、view/*）白名单限制的能力探针",
  adapter: codexAgent({
    version: codexVersion,
    configFile: "evals/codex.toml",
    before: [shell("cmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md")],
    skills: [],
  }),
  ...modelConfig,
  attempts: 1,
  evals: ["capabilities/"],
  flags: { ...runtime, ...graphFlags, skill: true, target: "lui", codexVersion },
  sandbox,
});
