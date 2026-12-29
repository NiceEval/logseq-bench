import { defineConfig } from "niceeval";
import { OpenAIProvider } from "niceeval/judge";

export default defineConfig({
  name: "Logseq Bench",
  maxConcurrency: 10,
  judgeProvider: OpenAIProvider({
    model: "gpt-6.3-astra",
    contextWindow: 128_000,
    baseUrl: process.env.CODEX_BASE_URL,
    apiKeyEnv: "CODEX_API_KEY",
  }),
  timeoutMs: 600_000,
});
