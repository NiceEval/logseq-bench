import { defineExperiment } from "niceeval";
import { reference } from "../../src/reference.ts";
import { graphFlags } from "../../src/graph.ts";
import { current, releaseFiles } from "../../src/runtime.ts";

export default defineExperiment({
  adapter: reference,
  evals: ["controls/"],
  flags: { ...releaseFiles(current).runtime, ...graphFlags, node: process.version },
  attempts: 1,
});
