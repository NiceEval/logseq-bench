import { defineExperiment } from "niceeval";
import { codexAgent } from "niceeval/adapter";
import { shell } from "niceeval/sandbox";
import { nativeSandbox } from "../src/agent.ts";
import { graphFlags } from "../src/graph.ts";
import { codexVersion } from "../src/installation.ts";
import { modelConfig } from "../src/runtime.ts";

const { sandbox, runtime } = nativeSandbox();

export default defineExperiment({
  adapter: codexAgent({
    version: codexVersion,
    configFile: "evals/codex.toml",
    before: [shell("test ! -e .agents/skills/logseq-cli")],
    skills: [],
  }),
  ...modelConfig,
  attempts: 1,
  evals: ["native-installation"],
  sandboxCache: { before: "bypass" },
  flags: { ...runtime, ...graphFlags, skill: false, target: "lui", codexVersion },
  sandbox,
});
