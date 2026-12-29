import { defineConfig } from "niceeval";

export default defineConfig({
  name: "Logseq Bench",
  maxConcurrency: 4,
  timeoutMs: 600_000,
});
