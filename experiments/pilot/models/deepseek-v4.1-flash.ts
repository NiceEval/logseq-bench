import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { shell } from "niceeval/sandbox";
import { nativeSandbox } from "../../../src/agent.ts";
import { graphFlags } from "../../../src/graph.ts";
import { codexVersion } from "../../../src/installation.ts";
import { modelConfig } from "../../../src/runtime.ts";

const { sandbox, runtime } = nativeSandbox();

export default defineExperiment({
  adapter: codexAgent({
    version: codexVersion,
    configFile: "evals/codex.toml",
    baseUrl: () => process.env.MODELS_BASE_URL?.trim() || process.env.CODEX_BASE_URL?.trim() || undefined,
    apiKey: () => {
      const key = process.env.MODELS_API_KEY?.trim() || process.env.CODEX_API_KEY?.trim();
      if (!key) throw new Error("Missing MODELS_API_KEY or CODEX_API_KEY");
      return key;
    },
    before: [shell("cmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md")],
    skills: [],
  }),
  model: "deepseek-v4.1-flash",
  reasoningEffort: modelConfig.reasoningEffort,
  attempts: 1,
  evals: ["pilot/"],
  flags: { ...runtime, ...graphFlags, skill: true, target: "lui", codexVersion },
  sandbox,
});
