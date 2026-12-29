import { defineConfig } from "niceeval";
import { OpenAIProvider } from "niceeval/judge";

const judgeModel = process.env.JUDGE_MODEL?.trim() || "gpt-6.3-astra";
const judgeBaseUrl = process.env.JUDGE_BASE_URL?.trim() || process.env.CODEX_BASE_URL?.trim() || undefined;

export default defineConfig({
  name: "Logseq Bench",
  maxConcurrency: 10,
  judgeProvider: OpenAIProvider({
    model: judgeModel,
    contextWindow: 128_000,
    baseUrl: judgeBaseUrl,
    apiKeyEnv: ["JUDGE_API_KEY", "CODEX_API_KEY"],
  }),
  timeoutMs: 600_000,
});
