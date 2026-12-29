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
    // LUI native bundles do not ship an official HTTP API agent skill; never leak the Node CLI skill.
    before: [shell("test ! -e .agents/skills/logseq-cli")],
    skills: [],
  }),
  model: "deepseek-v4.1-flash",
  reasoningEffort: modelConfig.reasoningEffort,
  attempts: 1,
  evals: ["pilot/"],
  flags: { ...runtime, ...graphFlags, skill: false, target: "lui", codexVersion },
  sandbox,
});
