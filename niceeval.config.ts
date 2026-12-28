import { defineConfig } from "niceeval";

export default defineConfig({
  name: "Logseq Bench",
  maxConcurrency: 2,
  timeoutMs: 300_000,
});
