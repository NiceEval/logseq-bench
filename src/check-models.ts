import { checkEndpointReachable, EndpointReachabilityError } from "niceeval/sandbox";
import { luiModels } from "./lui-models.ts";
import { modelConfig } from "./runtime.ts";

// Host-side preflight before graph preparation, Instabox allocation, or model calls.
// Default mode checks `pilot/models/` (deepseek-v4.1-flash, swe-2.1) + Judge endpoint.
// `--pilot` checks `pilot/2.0.4` + `pilot/lui` (gpt-6.3-astra) + Judge endpoint.
// `--probe` also sends a minimal 1-token chat completion probe to the Judge model
// to detect upstream quota limits (e.g. ChatGPT usageLimitExceeded) before allocating Instabox.
const args = new Set(process.argv.slice(2));
const pilotMode = args.has("--pilot");
const checkAll = args.has("--all");
const runProbe = args.has("--probe");
const allowSelfJudge = args.has("--allow-self-judge");

const instaboxKey = process.env.INSTABOX_API_KEY?.trim();
if (!instaboxKey) {
  console.error("缺少 INSTABOX_API_KEY，无法启动云端 Instabox 沙箱。");
  process.exitCode = 1;
} else {
  console.log("Instabox 凭据已配置（只读检查，未消耗每日启动额度）");
}

async function verifyGateway(options: {
  name: string;
  baseUrl: string | undefined;
  apiKeyEnv: string;
  requiredModels: readonly string[];
}) {
  if (!options.baseUrl || !process.env[options.apiKeyEnv]?.trim()) {
    console.error(`请先配置 ${options.name} 网关地址与 ${options.apiKeyEnv}`);
    process.exitCode = 1;
    return false;
  }
  try {
    await checkEndpointReachable({
      baseUrl: options.baseUrl,
      apiKeyEnv: options.apiKeyEnv,
      requiredModels: [...options.requiredModels],
      timeoutMs: 15_000,
    });
    console.log(`${options.name}网关已就绪，列出模型：${options.requiredModels.join("、")}`);
    return true;
  } catch (error) {
    if (error instanceof EndpointReachabilityError && error.reason === "missing-models") {
      console.error(`${options.name}网关未列出 ${(error.missingModels ?? options.requiredModels).join("、")}，未启动云端评测。`);
    } else if (error instanceof EndpointReachabilityError && error.reason === "status" && error.status !== undefined) {
      console.error(`无法查询 ${options.name} 模型列表，网关返回 HTTP ${error.status}`);
    } else {
      console.error(`无法查询 ${options.name} 模型列表：${error instanceof Error ? error.message : String(error)}`);
    }
    process.exitCode = 1;
    return false;
  }
}

async function probeChatCompletion(options: {
  name: string;
  baseUrl: string;
  apiKeyEnv: string;
  model: string;
}) {
  const apiKey = process.env[options.apiKeyEnv]?.trim();
  if (!apiKey) return;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: `Bearer ${apiKey}`,
  };
  const cfId = process.env.CF_ACCESS_CLIENT_ID?.trim();
  const cfSecret = process.env.CF_ACCESS_CLIENT_SECRET?.trim();
  if (cfId && cfSecret) {
    headers["CF-Access-Client-Id"] = cfId;
    headers["CF-Access-Client-Secret"] = cfSecret;
  }
  const url = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: options.model,
        messages: [{ role: "user", content: "Reply OK" }],
        max_tokens: 4,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 240);
      console.error(`${options.name}探针失败（HTTP ${res.status}）：${body}`);
      process.exitCode = 1;
      return;
    }
    console.log(`${options.name}探针通过（${options.model} 可正常推理）`);
  } catch (error) {
    console.error(`${options.name}探针异常：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

const codexBaseUrl = process.env.CODEX_BASE_URL?.trim();
const modelsBaseUrl = process.env.MODELS_BASE_URL?.trim() || codexBaseUrl;
const modelsApiKeyEnv = process.env.MODELS_API_KEY?.trim() ? "MODELS_API_KEY" : "CODEX_API_KEY";

const judgeModel = process.env.JUDGE_MODEL?.trim() || modelConfig.model;
const judgeBaseUrl = process.env.JUDGE_BASE_URL?.trim() || codexBaseUrl;
const judgeApiKeyEnv = process.env.JUDGE_API_KEY?.trim() ? "JUDGE_API_KEY" : "CODEX_API_KEY";

if (pilotMode || checkAll) {
  await verifyGateway({
    name: "Pilot Agent（2.0.4 / LUI）",
    baseUrl: codexBaseUrl,
    apiKeyEnv: "CODEX_API_KEY",
    requiredModels: [modelConfig.model],
  });
}

if (!pilotMode || checkAll) {
  await verifyGateway({
    name: "LUI 模型对比",
    baseUrl: modelsBaseUrl,
    apiKeyEnv: modelsApiKeyEnv,
    requiredModels: luiModels,
  });
}

const evaluatedModels = new Set<string>([
  ...(pilotMode || checkAll ? [modelConfig.model] : []),
  ...(!pilotMode || checkAll ? [modelConfig.model, ...luiModels] : []),
]);

if (evaluatedModels.has(judgeModel)) {
  const msg = `检测到 Judge 模型（${judgeModel}）与被测模型同源，开放式 Taste 评审存在自偏好偏差风险；建议设置独立的 JUDGE_MODEL（若确需复用，请加 --allow-self-judge）。`;
  if (allowSelfJudge) {
    console.warn(`警告：${msg}`);
  } else {
    console.error(msg);
    process.exitCode = 1;
  }
}

const judgeListed = await verifyGateway({
  name: `Judge 裁判（${judgeModel}）`,
  baseUrl: judgeBaseUrl,
  apiKeyEnv: judgeApiKeyEnv,
  requiredModels: [judgeModel],
});

if (runProbe && judgeListed && judgeBaseUrl) {
  await probeChatCompletion({
    name: "Judge 裁判",
    baseUrl: judgeBaseUrl,
    apiKeyEnv: judgeApiKeyEnv,
    model: judgeModel,
  });
}
