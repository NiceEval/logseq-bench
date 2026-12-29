import { cellScore, filterCounts, formatScore, matchesFilter, percent, scoreBar, totals, traceFilters } from "./score-view.js";
import { clientLocale, getHome } from "./src/i18n.ts";
import { traceListMessages } from "./src/trace-list-messages.ts";

const t = traceListMessages[clientLocale];
const $ = id => document.getElementById(id);
const { records, prompts, revision, labels, chartScopes, defaultScope, modelScope } = JSON.parse($("trace-index").textContent);
const symbol = { scored: "★", passed: "✓", partial: "◐", failed: "×", error: "!", unknown: "?", completed: "✓" };
function icon(state) {
  return '<span class="state ' + state + '" role="img" aria-label="' + t.state[state] + '">' + symbol[state] + '</span>';
}
function cellResult(record) {
  const score = cellScore(record);
  if (!score) return verdict(record.verdict === "scored" ? "unknown" : record.verdict);
  if (!score.scored) return verdict(record.verdict);
  const gateTag = score.zeroed ? '<span class="gate-badge">' + t.gateZeroed + "</span>" : "";
  return '<span class="verdict ' + score.tone + '">' + icon(score.tone) + formatScore(score.earned) + " / " +
    formatScore(score.possible) + " " + t.pointsUnit + "</span>" + gateTag;
}
function resultCell(record) {
  const score = cellScore(record);
  if (!score) return cellResult(record);
  const raw = score.zeroed ? '<span class="raw-note">' + t.rawPoints(formatScore(score.raw)) + "</span>" : "";
  return '<div class="result-cell">' + cellResult(record) + scoreBar(score.ratio, score.rawRatio, score.tone) + raw + "</div>";
}
function durationCell(record) {
  if (!record) return "-";
  const agent = Number.isFinite(record.agentMs) ? '<span class="split">' + t.agentDuration(duration(record.agentMs)) + "</span>" : "";
  return duration(record.duration) + agent;
}
function duration(ms) {
  if (ms == null) return "-";
  const s = Math.round(ms / 1000);
  const value = s >= 60 ? `${Math.floor(s / 60)} ${t.minute} ${s % 60}` : (ms / 1000).toFixed(1);
  return value + " " + t.second;
}
function dateText(date) {
  return date ? new Date(date).toLocaleString(clientLocale, { hour12: false }) : t.unknownTime;
}
const esc = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const version = r => labels?.[r.version] ?? (r.version === "lui" ? "LUI " + revision : "Logseq " + r.version);
const experiment = r => [version(r), r.model, r.reasoning].join(" · ");
const verdict = state => '<span class="verdict ' + state + '">' + icon(state) + t.state[state] + '</span>';
const tokens = r => r?.tokens?.toLocaleString("en-US") ?? "-";
const cost = r => r?.cost == null ? "-" : "$" + r.cost.toFixed(3);
const url = new URL(location.href);
const byModel = url.searchParams.get("compare") === "models";
const home = new URL(getHome(clientLocale), location.href);
for (const key of ["compare", "scope"]) {
  if (url.searchParams.has(key)) home.searchParams.set(key, url.searchParams.get(key));
}
$("back").href = home + "#scores";
$("back").textContent = "← " + (byModel ? t.backModels : t.backVersions);
document.querySelector('nav a[href$="#scores"]').href = $("back").href;
const chartLink = document.querySelector('nav a[href$="#trends"]');
if (chartScopes.includes(url.searchParams.get("scope") || (byModel ? modelScope : defaultScope))) {
  chartLink.href = home + "#trends";
}

function start() {
  const picker = $("experiment");
  const dialog = $("trace-dialog");
  const body = $("trace-body");
  let unmount;
  const cache = new Map();
  const runs = new Map();
  for (const record of records) {
    if (!runs.has(record.run)) runs.set(record.run, []);
    runs.get(record.run).push(record);
  }
  for (const [id, [r]] of runs) {
    picker.add(new Option(experiment(r) + " · " + id.slice(0, 8), id));
  }
  let request;
  let filter = traceFilters[url.searchParams.get("filter")] ? url.searchParams.get("filter") : "all";
  function sync(id, key) {
    if (filter === "all") url.searchParams.delete("filter");
    else url.searchParams.set("filter", filter);
    url.searchParams.set("run", id);
    if (key) url.searchParams.set("attempt", key);
    else url.searchParams.delete("attempt");
    history.replaceState(null, "", url);
  }
  async function loadDetail(key, signal) {
    if (cache.has(key)) return cache.get(key);
    const res = await fetch(import.meta.env.BASE_URL + "traces/" + encodeURIComponent(key) + ".json", { signal });
    if (!res.ok) throw new Error();
    const detail = await res.json();
    if (!signal.aborted) cache.set(key, detail);
    return detail;
  }
  async function show(r) {
    request?.abort();
    unmount?.();
    unmount = undefined;
    request = new AbortController();
    const { signal } = request;
    sync(r.run, r.key);
    $("trace-title").textContent = "pilot/" + r.task;
    $("trace-meta").textContent = experiment(r) + " · " + r.run.slice(0,8);
    body.textContent = t.loading;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    try {
      const [detail, { mountDetail }] = await Promise.all([
        loadDetail(r.key, signal),
        import("./src/components/TraceDetail.tsx"),
      ]);
      if (signal.aborted) return;
      body.innerHTML = '<div class="metrics">' + cellResult(r) +
        (cellScore(r)?.zeroed ? '<span class="raw-note">' + t.rawPoints(formatScore(cellScore(r).raw)) + "</span>" : "") +
        '<span>' + tokens(r) + " " + t.tokens + '</span><span>' + cost(r) +
        '</span><span>' + t.calls(detail.calls.length) + '</span></div><div class="detail-content"></div>';
      unmount = mountDetail(body.lastElementChild, detail, r);
    } catch {
      if (signal.aborted) return;
      body.innerHTML = t.loadError + '<button id="retry">' + t.retry + '</button>';
      $("retry").onclick = () => show(r);
    }
  }
  function list(id) {
    $("traces").querySelector(".warning")?.remove();
    picker.value = id;
    const cells = runs.get(id);
    if (!cells) {
      $("summary").textContent = t.missingRun;
      $("evals").replaceChildren();
      $("filters").replaceChildren();
      return;
    }
    const [r] = cells;
    const tasks = Object.keys(prompts);
    const sum = totals(cells);
    const active = r.state === "active" ? t.running + " · " : "";
    const totalsHtml = sum.scored
      ? active + t.evals(tasks.length) + '　<span class="passed">' +
        t.totalScore(formatScore(sum.earned), formatScore(sum.possible), percent(sum.ratio * 100)) + "</span>" +
        (sum.zeroed ? '　<span class="muted">' + t.rawTotal(formatScore(sum.raw), percent(sum.rawRatio * 100)) + "</span>" +
          '　<span class="failed">' + t.zeroedCount(sum.zeroed) + "</span>" : "") +
        scoreBar(sum.ratio, sum.rawRatio)
      : active + t.evals(tasks.length) + '　<span class="passed">' + sum.passed + " " + t.passed + '</span>　<span class="failed">' +
        sum.failed + " " + t.failed + "</span>";
    $("summary").innerHTML = '<div><h2>' + esc(r.experiment) + '</h2><div class="meta">' +
      esc(experiment(r)) + ' · ' + dateText(r.date) + ' · ' + id.slice(0,8) +
      '</div></div><div class="totals">' + totalsHtml + '</div>';
    const counts = filterCounts(cells);
    if (!counts.some(c => c.filter === filter)) filter = "all";
    sync(id);
    $("filters").innerHTML = counts.map(c => '<button type="button" data-filter="' + c.filter + '" aria-pressed="' +
      (c.filter === filter) + '">' + (t.filters[c.filter] ?? c.label) + ' <span>' + (c.filter === "all" ? tasks.length : c.count) + "</span></button>").join("");
    const rows = tasks.flatMap((task, i) => {
      const cell = cells.find(c => c.task === task);
      if (filter !== "all" && !(cell && matchesFilter(cell, filter))) return [];
      const label = "pilot/" + task;
      const action = cell ? '<button type="button" data-key="' + esc(cell.key) + '" aria-haspopup="dialog" aria-label="' +
        esc(t.viewTask(label)) + '">' + t.view + ' <span>›</span></button>' : "-";
      return ['<tr><td>' + String(i + 1).padStart(2, "0") + '</td><th scope="row"><code>' + esc(label) + '</code><p lang="zh-CN" translate="no">' + esc(prompts[task]) + '</p></th>' +
        '<td>' + (cell ? resultCell(cell) : "-") + '</td><td>' + durationCell(cell) +
        '</td><td>' + tokens(cell) + (cell?.tokens == null ? "" : '<span class="unit"> ' + t.tokens + '</span>') + '</td><td>' + cost(cell) + '</td><td>' + action + '</td></tr>'];
    });
    const empty = rows.length ? "" : '<tr><td colspan="7" class="no-match">' + t.noMatch + "</td></tr>";
    const headers = ["#", "Eval", sum.scored ? t.score : t.result, t.duration, t.tokens, t.cost, "Trace"];
    $("evals").innerHTML = '<table><thead><tr>' + headers.map(h => '<th scope="col">' + h + '</th>').join("") +
      '</tr></thead><tbody>' + rows.join("") + empty + '</tbody></table>';
  }
  $("evals").onclick = event => {
    const button = event.target.closest("tr")?.querySelector("button[data-key]");
    if (button) show(runs.get(picker.value).find(r => r.key === button.dataset.key));
  };
  $("filters").onclick = event => {
    const button = event.target.closest("button[data-filter]");
    if (!button) return;
    filter = button.dataset.filter;
    list(picker.value);
  };
  picker.onchange = () => list(picker.value);
  $("dismiss").onclick = () => dialog.close();
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  };
  dialog.onclose = () => {
    request?.abort();
    unmount?.();
    unmount = undefined;
    sync(picker.value);
  };
  const key = url.searchParams.get("attempt");
  const requested = url.searchParams.get("run");
  const match = records.find(r => r.key === key && (!requested || r.run === requested));
  const fallback = byModel ? records.find(r => r.version === "lui") : records[0];
  const initial = requested ?? match?.run ?? (key ? null : fallback?.run);
  list(initial);
  if (match) show(match);
  else if (key && runs.has(initial)) $("summary").insertAdjacentHTML("afterend", '<p class="warning">' + t.missingAttempt + '</p>');
}
if (records.length) start();
