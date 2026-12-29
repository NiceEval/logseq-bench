import { defineExperiment } from "niceeval";
import { reference } from "../../src/reference.ts";
import { graphFlags } from "../../src/graph.ts";
import { releaseFiles } from "../../src/runtime.ts";

export default defineExperiment({
  adapter: reference,
  evals: ["controls/"],
  flags: { ...releaseFiles("2.0.3").runtime, ...graphFlags, node: process.version },
  attempts: 1,
});
