import { clientLocale } from "./i18n.ts";

const zh = {
  comparison: "实验对比",
  versions: "版本对比",
  models: "模型对比",
  configuration: "选择实验配置",
  model: "模型",
  passRate: "得分",
  scoreRate: "得分",
  scoreMode: "计分方式",
  finalScore: "最终得分（含红线归零）",
  rawScore: "原始得分",
  finalShort: "最终得分",
  rawShort: "原始得分",
  pointsUnit: "分",
  gateZeroed: (n: number, alt: string) => `${n} 题红线归零 · ${alt}`,
  rawPrefix: "原始 ",
  finalPrefix: "最终 ",
  partial: "未完整",
  viewTrace: (name: string) => `查看 ${name} 的执行轨迹`,
  horizontalAxis: "横轴指标",
  metrics: {
    cost: { tab: "花销", label: "总花销", direction: "花销更低" },
    tokens: { tab: "Token", label: "总 Token", direction: "Token 更少" },
    speed: { tab: "耗时", label: "Agent 耗时", direction: "耗时更短" },
  },
  minutes: "分",
  point: (name: string, rate: string) => `${name} · ${rate} · 查看执行轨迹`,
  chart: (metric: string) => `得分率与${metric}，方向键切换实验，回车查看执行轨迹`,
};

const en: typeof zh = {
  comparison: "Compare experiments",
  versions: "Versions",
  models: "Models",
  configuration: "Select experiment settings",
  model: "Model",
  passRate: "Score",
  scoreRate: "Score",
  scoreMode: "Scoring mode",
  finalScore: "Final score (with red-line gates)",
  rawScore: "Raw score",
  finalShort: "Final score",
  rawShort: "Raw score",
  pointsUnit: "pts",
  gateZeroed: (n, alt) => `${n} gate-zeroed · ${alt}`,
  rawPrefix: "Raw ",
  finalPrefix: "Final ",
  partial: "Partial",
  viewTrace: name => `View traces for ${name}`,
  horizontalAxis: "Horizontal axis",
  metrics: {
    cost: { tab: "Cost", label: "Total cost", direction: "Lower cost" },
    tokens: { tab: "Tokens", label: "Total tokens", direction: "Fewer tokens" },
    speed: { tab: "Time", label: "Agent time", direction: "Less time" },
  },
  minutes: "min",
  point: (name, rate) => `${name} · ${rate} · View traces`,
  chart: metric => `Score vs. ${metric.toLowerCase()}. Use the arrow keys to switch experiments and Enter to view traces.`,
};

export const dashboardMessages = { "zh-CN": zh, en };
export const dashboard = dashboardMessages[clientLocale];
