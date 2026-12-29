/// <reference types="astro/client" />
export type Locale = "zh-CN" | "en";

export function getHome(locale: Locale) {
  return import.meta.env.BASE_URL + (locale === "en" ? "en/" : "");
}

export function getLocale(pathname: string): Locale {
  const english = getHome("en");
  return pathname.startsWith(english) || pathname === english.slice(0, -1) ? "en" : "zh-CN";
}

export const clientLocale: Locale =
  typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "zh-CN";

export const siteMessages = {
  "zh-CN": {
    nav: "站点导航", menu: "更多导航", home: "首页", leaderboard: "排行榜",
    efficiency: "效率对比", traces: "执行轨迹", graph: "评估 Graph",
    title: "版本与模型对比", top: "回到顶部",
    description: "在同一份 Logseq 知识图谱中，评估 Codex 跨页检索、更新任务、编辑大纲和关联标签的能力。",
  },
  en: {
    nav: "Site navigation", menu: "Navigation menu", home: "Home", leaderboard: "Leaderboard",
    efficiency: "Efficiency", traces: "Traces", graph: "Evaluation Graph",
    title: "Version and model comparisons", top: "Back to top",
    description: "Compare how Codex searches across pages, updates tasks, edits outlines and links tags in the same Logseq graph.",
  },
};
