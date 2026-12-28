import { defineExperiment } from "niceeval";
import { reference } from "../src/reference.ts";
import { runtime } from "../src/runtime.ts";

export default defineExperiment({
  adapter: reference,
  evals: ["controls/"],
  flags: { ...runtime, node: process.version },
  attempts: 1,
});
