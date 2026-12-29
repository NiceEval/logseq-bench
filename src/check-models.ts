import { checkEndpointReachable, EndpointReachabilityError } from "niceeval/sandbox";
import { luiModels } from "./lui-models.ts";

// Check availability before graph preparation, cloud allocation or model calls.
const { CODEX_BASE_URL, CODEX_API_KEY } = process.env;
if (!CODEX_BASE_URL || !CODEX_API_KEY) {
  console.error("请先配置 CODEX_BASE_URL 和 CODEX_API_KEY");
  process.exitCode = 1;
} else {
  try {
    await checkEndpointReachable({
      baseUrl: CODEX_BASE_URL,
      apiKeyEnv: "CODEX_API_KEY",
      requiredModels: luiModels,
      timeoutMs: 15_000,
    });
    console.log("网关已列出 " + luiModels.join("、"));
  } catch (error) {
    if (error instanceof EndpointReachabilityError && error.reason === "missing-models") {
      console.error("当前网关未列出 " + (error.missingModels ?? luiModels).join("、") + "，未启动云端评测。");
    } else if (error instanceof EndpointReachabilityError && error.reason === "status" && error.status !== undefined) {
      console.error("无法查询模型列表，网关返回 HTTP " + error.status);
    } else {
      console.error("无法查询模型列表：" + (error instanceof Error ? error.message : String(error)));
    }
    process.exitCode = 1;
  }
}
