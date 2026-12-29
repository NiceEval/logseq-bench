import { availableAxes, metricKeys } from "./efficiency.js";
import { formatScore, modeEarned, modeTotal, percent, scoreBar } from "./score-view.js";
import { clientLocale, siteMessages } from "./src/i18n.ts";
import { dashboard as t } from "./src/dashboard-messages.ts";

// Runs have already been filtered by fixture and experiment on the host.
{
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const data = JSON.parse($("#scores-data").textContent);
  const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const model = $("#model");
  const versionColors = ["#8ea4c8", "#f29e61", "#55d6be", "#df9fce", "#e9cf7c"];
  const modelColors = ["#55d6be", "#f29e61", "#8ea4c8", "#df9fce", "#e9cf7c"];
  let activeAxis = "cost";
  const params = new URLSearchParams(location.search);
  let scoreMode = params.get("score") === "raw" ? "raw" : "final";
  const modeButtons = $$("#score-mode button");

  const traceLink = $("#trace-link");
  const tracePath = traceLink.href;
  const chartLink = $("nav a[href='#trends']");
  const tabs = $$(".comparison-tabs button");
  let byModel = false;
  const entries = () => byModel ? data.models : data.groups;
  const group = () => entries()[model.selectedIndex];
  const colorFor = (_row, i) => (byModel ? modelColors : versionColors)[i % versionColors.length];
  const scope = entry => byModel ? entry.reasoning : entry.model + "/" + entry.reasoning;
  const selected = row => row.history[row.selected];
  const points = (row, key) => selected(row)?.scores[key] ?? null;
  const total = row => modeTotal(selected(row)?.scores, scoreMode);
  const scoreSummary = scores => {
    const earned = modeEarned(scores, scoreMode);
    if (earned != null) return formatScore(earned);
    const value = modeTotal(scores, scoreMode);
    return value == null ? null : percent(value);
  };
  // 得分单元格：计分运行只显示单个分数与进度条；红线归零时补充提示
  const scoreCell = scores => {
    const value = modeTotal(scores, scoreMode);
    const raw = scores.scored ? scores.rawTotal : scores.total;
    const bar = scoreMode === "final" ? scoreBar(scores.total / 100, raw / 100) : scoreBar(value / 100);
    const earned = modeEarned(scores, scoreMode);
    const label = earned != null ? formatScore(earned) : percent(value);
    const alt = earned != null
      ? (scoreMode === "final" ? t.rawPrefix + formatScore(scores.rawEarned) : t.finalPrefix + formatScore(scores.earned))
      : (scoreMode === "final" ? t.rawPrefix + percent(scores.rawTotal) : t.finalPrefix + percent(scores.total));
    const gate = scores.scored && scores.zeroedByGate ? '<span class="gate-note">' + t.gateZeroed(scores.zeroedByGate, alt) + "</span>" : "";
    return '<div class="score-cell"><span class="pct">' + label + "</span>" + bar + "</div>" + gate;
  };
  // 耗时单元格：总耗时，阶段明细齐全时补充 Agent 执行与环境准备
  const durationCell = scores => {
    const split = Number.isFinite(scores?.totalAgentMs) && Number.isFinite(scores?.totalPrepareMs)
      ? '<span class="split">' + t.agentSplit(formatSpeed(scores.totalAgentMs), formatSpeed(scores.totalPrepareMs)) + "</span>" : "";
    return formatSpeed(scores?.totalDurationMs ?? null) + split;
  };
  const formatSpeed = ms => {
    if (ms == null) return "-";
    const s = Math.round(ms / 1000);
    return s >= 60 ? Math.floor(s / 60) + "m " + (s % 60) + "s" : (ms / 1000).toFixed(1) + "s";
  };
  const formatTokens = n => n == null ? "-" : n >= 1_000_000 ? (n / 1_000_000).toFixed(2) + "M" : n >= 1000 ? Math.round(n).toLocaleString("en-US") : String(Math.round(n));
  const formatCost = usd => usd == null ? "-" : "$" + usd.toFixed(usd >= 1 ? 2 : 3);

  function switchTab(id, requestedScope) {
    byModel = id === "models";
    for (const tab of tabs) {
      tab.setAttribute("aria-selected", String(tab.id === id));
      tab.tabIndex = tab.id === id ? 0 : -1;
    }
    $("#comparison").setAttribute("aria-labelledby", id);
    model.hidden = entries().length <= 1;
    model.replaceChildren();
    for (const entry of entries()) {
      const label = byModel ? "LUI " + entry.revision : entry.model;
      model.add(new Option(label + " · " + entry.reasoning, scope(entry)));
    }
    if (entries().some(entry => scope(entry) === requestedScope)) model.value = requestedScope;
    showModel();
  }

  for (const tab of tabs) {
    tab.onclick = () => switchTab(tab.id, model.value);
    tab.onkeydown = event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[1] : tabs.find(t => t !== tab);
      target.focus();
      target.click();
    };
  }

  function showModel() {
    const url = new URL(location.href);
    if (byModel) url.searchParams.set("compare", "models");
    else url.searchParams.delete("compare");
    if (model.selectedIndex > 0) url.searchParams.set("scope", model.value);
    else url.searchParams.delete("scope");
    if (scoreMode === "raw") url.searchParams.set("score", "raw");
    else url.searchParams.delete("score");
    history.replaceState(null, "", url);
    // 只有计分题才区分原始分与最终分，旧版通过制记录隐藏切换
    const scored = group().rows.some(row => selected(row)?.scores?.scored);
    $("#score-mode").hidden = !scored;
    for (const btn of modeButtons) btn.setAttribute("aria-pressed", String(btn.dataset.mode === scoreMode));
    $("#score-axis").textContent = (scored ? (scoreMode === "raw" ? t.rawShort : t.finalShort) : t.scoreRate) + " ↑";
    const traces = new URL(tracePath);
    if (byModel) traces.searchParams.set("compare", "models");
    if (model.selectedIndex > 0) traces.searchParams.set("scope", model.value);
    traceLink.href = traces.href;
    renderRanking();
    plot();
  }

  function renderRanking() {
    const currentGroup = group();
    const rows = currentGroup.rows.map((row, i) => ({ row, i, total: total(row) }));
    rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.i - b.i);
    let rank;
    const header = ["#", byModel ? t.model : "Logseq", t.passRate,
      t.metrics.cost.label, t.metrics.tokens.label, t.metrics.speed.label, siteMessages[clientLocale].traces];
    $("#ranking").innerHTML = '<table><thead><tr>' + header.map(h => '<th scope="col">' + h + '</th>').join("") +
      '</tr></thead><tbody>' + rows.map(({ row, i, total }, index) => {
        if (!index || rows[index - 1].total !== total) rank = index + 1;
        const scores = selected(row)?.scores;
        const note = total === null ? (row.history.length ? t.partial : "-") : scoreCell(scores);
        const color = colorFor(row, i);
        const run = selected(row) ?? row.history[0];
        const url = new URL(traceLink.href);
        if (run) url.searchParams.set("run", run.id);
        const link = run ? '<a href="' + esc(url.pathname + url.search) + '" aria-label="' +
          esc(t.viewTrace(row.label)) + '"><span class="ref">Trace</span></a>' : "-";
        return '<tr data-row="' + i + '"><td>' + (total === null ? "-" : rank) + '</td><th scope="row">' +
          '<span class="dot" style="background:' + color + '"></span>' + esc(row.label) + '</th>' +
          '<td class="' + (total === null ? "pending" : "earned") + '">' + note + '</td>' +
          '<td>' + formatCost(points(row, "totalCostUsd")) + '</td>' +
          '<td>' + formatTokens(points(row, "totalTokens")) + '</td>' +
          '<td>' + durationCell(scores) + '</td><td>' + link + '</td></tr>';
      }).join("") + '</tbody></table>';
  }

  const formats = { cost: formatCost, tokens: formatTokens, speed: formatSpeed, agent: formatSpeed };
  const buttons = $$(".axis-tab");
  let chart;
  let revision = 0;
  async function plot() {
    const request = ++revision;
    const axes = availableAxes(group());
    $("#trends").hidden = !axes.length;
    chartLink.href = axes.length ? "#trends" : location.pathname + "#trends";
    if (!axes.length) {
      chart?.destroy();
      $("#plot-labels").replaceChildren();
      chart = undefined;
      return;
    }
    if (!axes.includes(activeAxis)) activeAxis = axes[0];
    for (const btn of buttons) {
      btn.disabled = !axes.includes(btn.dataset.axis);
      const active = btn.dataset.axis === activeAxis;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
    const key = metricKeys[activeAxis];
    const { label, direction } = t.metrics[activeAxis];
    $("#usage").textContent = direction + " →";
    // Keep the leaderboard usable while loading the chart, and skip it for single runs.
    const { renderChart } = await import("./efficiency-chart.js");
    if (request !== revision) return;
    const minutes = (activeAxis === "speed" || activeAxis === "agent") && group().rows.some(row => points(row, key) >= 60000);
    const tick = minutes ? value => value + " " + t.minutes : formats[activeAxis];
    const scored = group().rows.some(row => selected(row)?.scores?.scored);
    const data = group().rows.flatMap((row, i) => {
      const scores = selected(row)?.scores;
      const tr = $('#ranking tr[data-row="' + i + '"]');
      tr.classList.remove("highlight");
      tr.onpointerenter = tr.onpointerleave = tr.onfocusin = tr.onfocusout = null;
      const y = scored ? modeEarned(scores, scoreMode) : modeTotal(scores, scoreMode);
      if (!Number.isFinite(scores?.[key]) || y == null) return [];
      return [{
        id: i, label: row.label, color: colorFor(row, i), tr,
        x: minutes ? scores[key] / 60000 : scores[key], y, rate: scoreSummary(scores),
        details: Object.entries(metricKeys).map(([axis, scoreKey]) =>
          ({ label: t.metrics[axis].label, value: formats[axis](scores[scoreKey]) })),
      }];
    });
    chart = renderChart(chart, data, label, tick, scored ? formatScore : undefined, !scored);
  }

  for (const btn of buttons) {
    btn.onclick = () => {
      activeAxis = btn.dataset.axis;
      plot();
    };
  }

  for (const btn of modeButtons) {
    btn.onclick = () => {
      scoreMode = btn.dataset.mode;
      showModel();
    };
  }

  model.onchange = showModel;
  switchTab(params.get("compare") === "models" ? "models" : "versions", params.get("scope"));
}
