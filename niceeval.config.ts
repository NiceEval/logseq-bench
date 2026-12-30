import { defineConfig } from "niceeval";
import { OpenAIProvider, type JudgeReasoningEffort } from "niceeval/judge";

// 正式模型对比请通过 JUDGE_MODEL（与可选 JUDGE_BASE_URL / JUDGE_API_KEY / JUDGE_REASONING_EFFORT）指定独立于被测模型的裁判，避免自偏好偏差。
const judgeModel = process.env.JUDGE_MODEL?.trim() || "gpt-6.3-astra";
const judgeBaseUrl = process.env.JUDGE_BASE_URL?.trim() || process.env.CODEX_BASE_URL?.trim() || undefined;
const judgeReasoningEffort = (process.env.JUDGE_REASONING_EFFORT?.trim() || "low") as JudgeReasoningEffort;

export default defineConfig({
  name: "Logseq Bench",
  maxConcurrency: 10,
  judgeProvider: OpenAIProvider({
    model: judgeModel,
    contextWindow: 128_000,
    reasoningEffort: judgeReasoningEffort,
    baseUrl: judgeBaseUrl,
    apiKeyEnv: ["JUDGE_API_KEY", "CODEX_API_KEY"],
  }),
  timeoutMs: 840_000,
});
