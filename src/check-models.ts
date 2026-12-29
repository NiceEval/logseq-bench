import { luiModels } from "./lui-models.ts";

// Check availability before graph preparation, cloud allocation or model calls.
const { CODEX_BASE_URL, CODEX_API_KEY, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET } = process.env;
if (!CODEX_BASE_URL || !CODEX_API_KEY) throw new Error("请先配置 CODEX_BASE_URL 和 CODEX_API_KEY");
const headers: Record<string, string> = { Authorization: "Bearer " + CODEX_API_KEY };
if (CF_ACCESS_CLIENT_ID && CF_ACCESS_CLIENT_SECRET) {
  headers["CF-Access-Client-Id"] = CF_ACCESS_CLIENT_ID;
  headers["CF-Access-Client-Secret"] = CF_ACCESS_CLIENT_SECRET;
}
const response = await fetch(CODEX_BASE_URL.replace(/\/+$/, "") + "/models", {
  headers, redirect: "error", signal: AbortSignal.timeout(15_000),
});
if (!response.ok) throw new Error("无法查询模型列表，网关返回 HTTP " + response.status);
const catalog = await response.json() as { data: { id: string }[] };
const available = new Set(catalog.data.map(item => item.id));
const missing = luiModels.filter(model => !available.has(model));
if (missing.length) {
  console.error("当前网关未列出 " + missing.join("、") + "，未启动云端评测。");
  process.exitCode = 1;
} else {
  console.log("网关已列出 " + luiModels.join("、"));
}
