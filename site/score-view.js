// 排行榜与轨迹页共用的计分展示逻辑，只做纯计算，可在浏览器与 Node 测试中直接运行。

// 分数保留一位小数，整数不带小数点
export function formatScore(n) {
  if (n == null || !Number.isFinite(n)) return "-";
  const rounded = Math.round(n * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return Number.isInteger(normalized) ? String(normalized) : normalized.toFixed(1);
}

export const percent = n => n == null || !Number.isFinite(n) ? "-" : Number(n.toFixed(1)) + "%";

export const scoreModes = { final: "最终得分（含红线归零）", raw: "原始得分" };

// 按计分方式取一次运行的得分率；旧版通过制记录没有原始分，两种方式相同
export function modeTotal(scores, mode) {
  if (!scores || !Number.isFinite(scores.total)) return null;
  return mode === "raw" && scores.scored && Number.isFinite(scores.rawTotal) ? scores.rawTotal : scores.total;
}

// 按计分方式取一次运行的得分点数
export function modeEarned(scores, mode) {
  if (!scores?.scored) return null;
  return mode === "raw" && Number.isFinite(scores.rawEarned) ? scores.rawEarned : scores.earned;
}

// 单题结果：计分题给出得分、原始分与比例；旧版通过制按 1/0 折算，异常题返回 null
export function cellScore(record) {
  if (!record) return null;
  if (record.verdict === "scored") {
    const { earned, possible } = record;
    if (!Number.isFinite(earned) || !Number.isFinite(possible) || possible <= 0) return null;
    const raw = Number.isFinite(record.rawEarned) ? record.rawEarned : earned;
    const zeroed = Boolean(record.zeroedByGate);
    const tone = zeroed ? "failed" : earned >= possible ? "passed" : earned > 0 ? "partial" : "failed";
    return {
      scored: true, earned, possible, raw, zeroed, tone,
      ratio: Math.min(1, Math.max(0, earned / possible)),
      rawRatio: Math.min(1, Math.max(0, raw / possible)),
    };
  }
  if (record.verdict === "passed" || record.verdict === "failed") {
    const point = record.verdict === "passed" ? 1 : 0;
    return {
      scored: false, earned: point, possible: 1, raw: point, zeroed: false,
      tone: record.verdict, ratio: point, rawRatio: point,
    };
  }
  return null;
}

export const traceFilters = { all: "全部", deducted: "有扣分", perfect: "满分", zeroed: "红线归零" };

// 筛选口径：异常题也算有扣分；红线归零的题即使原始满分也不算满分
export function matchesFilter(record, filter) {
  if (filter === "all") return true;
  const score = cellScore(record);
  if (filter === "deducted") return score ? score.earned < score.possible : record?.verdict === "error";
  if (filter === "perfect") return Boolean(score && !score.zeroed && score.earned >= score.possible);
  if (filter === "zeroed") return Boolean(score?.zeroed);
  throw new Error("Unknown trace filter: " + filter);
}

// 每个筛选项的题数；没有计分题时不提供红线归零筛选
export function filterCounts(records) {
  const counts = Object.fromEntries(Object.keys(traceFilters)
    .map(filter => [filter, records.filter(record => matchesFilter(record, filter)).length]));
  const scored = records.some(record => record.verdict === "scored");
  return Object.entries(counts).filter(([filter]) => filter !== "zeroed" || scored)
    .map(([filter, count]) => ({ filter, label: traceFilters[filter], count }));
}

// 一组题目的合计：计分题累加点数，旧版通过制累加通过数
export function totals(records) {
  const scored = records.map(cellScore).filter(score => score?.scored);
  if (!scored.length) {
    return {
      scored: false,
      passed: records.filter(r => r.verdict === "passed").length,
      failed: records.filter(r => r.verdict === "failed").length,
    };
  }
  const sum = key => scored.reduce((total, score) => total + score[key], 0);
  const possible = sum("possible");
  return {
    scored: true, earned: sum("earned"), raw: sum("raw"), possible,
    zeroed: scored.filter(score => score.zeroed).length,
    deducted: scored.filter(score => score.earned < score.possible).length,
    ratio: possible > 0 ? sum("earned") / possible : 0,
    rawRatio: possible > 0 ? sum("raw") / possible : 0,
  };
}

// 进度条：实色为当前得分，斜纹为被红线扣除的原始分
export function scoreBar(ratio, rawRatio = ratio, tone = "passed") {
  const fill = Math.round(Math.min(1, Math.max(0, ratio)) * 1000) / 10;
  const lost = Math.round(Math.max(0, Math.min(1, rawRatio) - Math.min(1, Math.max(0, ratio))) * 1000) / 10;
  return '<span class="score-bar ' + tone + '" aria-hidden="true"><i style="width:' + fill + '%"></i>' +
    (lost > 0 ? '<b style="left:' + fill + "%;width:" + lost + '%"></b>' : "") + "</span>";
}
