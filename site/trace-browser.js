import { cellScore, filterCounts, formatScore, matchesFilter, percent, scoreBar, totals, traceFilters } from "./score-view.js";

const $ = id => document.getElementById(id);
const { records, prompts, revision, chartScopes, defaultScope, modelScope } = JSON.parse($("trace-index").textContent);
const stateLabels = { scored: "已计分", passed: "通过", partial: "部分得分", failed: "未通过", error: "异常", unknown: "未知", completed: "完成" };
const symbol = { scored: "★", passed: "✓", partial: "◐", failed: "×", error: "!", unknown: "?", completed: "✓" };
function icon(state) {
  return '<span class="state ' + state + '" role="img" aria-label="' + stateLabels[state] + '">' + symbol[state] + '</span>';
}
// 单题结果：计分题显示得分与红线归零，旧版通过制保留通过/未通过
function cellResult(record) {
  const score = cellScore(record);
  if (!score) return verdict(record.verdict === "scored" ? "unknown" : record.verdict);
  if (!score.scored) return verdict(record.verdict);
  const gateTag = score.zeroed ? '<span class="gate-badge">红线归零</span>' : "";
  return '<span class="verdict ' + score.tone + '">' + icon(score.tone) + formatScore(score.earned) + " / " +
    formatScore(score.possible) + " 分</span>" + gateTag;
}
// 表格单元格在结果下方追加进度条；红线归零时用斜纹标出被扣除的原始分
function resultCell(record) {
  const score = cellScore(record);
  if (!score) return cellResult(record);
  const raw = score.zeroed ? '<span class="raw-note">原始 ' + formatScore(score.raw) + " 分</span>" : "";
  return '<div class="result-cell">' + cellResult(record) + scoreBar(score.ratio, score.rawRatio, score.tone) + raw + "</div>";
}
// 耗时单元格：有阶段明细时补充 Agent 执行耗时
function durationCell(record) {
  if (!record) return "-";
  const agent = Number.isFinite(record.agentMs) ? '<span class="split">Agent ' + duration(record.agentMs) + "</span>" : "";
  return duration(record.duration) + agent;
}
const seconds = ms => (ms / 1000).toFixed(1) + " 秒";
function duration(ms) {
  if (ms == null) return "-";
  const s = Math.round(ms / 1000);
  return s >= 60 ? Math.floor(s / 60) + " 分 " + s % 60 + " 秒" : seconds(ms);
}
function dateText(date) {
  return date ? new Date(date).toLocaleString("zh-CN", { hour12: false }) : "时间未知";
}
const esc = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const version = r => r.version === "lui" ? "LUI " + revision : r.version === "lui-cli" ? "LUI " + revision + " (CLI)" : "Logseq " + r.version;
const experiment = r => [version(r), r.model, r.reasoning].join(" · ");
const verdict = state => '<span class="verdict ' + state + '">' + icon(state) + stateLabels[state] + '</span>';
const tokens = r => r?.tokens?.toLocaleString("en-US") ?? "-";
const cost = r => r?.cost == null ? "-" : "$" + r.cost.toFixed(3);
const url = new URL(location.href);
const byModel = url.searchParams.get("compare") === "models";
const home = new URL("../", location.href);
for (const key of ["compare", "scope"]) {
  if (url.searchParams.has(key)) home.searchParams.set(key, url.searchParams.get(key));
}
$("back").href = home + "#scores";
$("back").textContent = byModel ? "← 返回模型对比" : "← 返回版本对比";
document.querySelector('nav a[href$="#scores"]').href = $("back").href;
const chartLink = document.querySelector('nav a[href$="#trends"]');
chartLink.href = home + "#trends";
chartLink.hidden = !chartScopes.includes(url.searchParams.get("scope") || (byModel ? modelScope : defaultScope));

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
    const res = await fetch("./" + encodeURIComponent(key) + ".json", { signal });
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
    body.textContent = "正在读取轨迹…";
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    try {
      const [detail, { mountDetail }] = await Promise.all([
        loadDetail(r.key, signal),
        import("./src/components/TraceDetail.tsx"),
      ]);
      if (signal.aborted) return;
      body.innerHTML = '<div class="metrics">' + cellResult(r) +
        (cellScore(r)?.zeroed ? '<span class="raw-note">原始 ' + formatScore(cellScore(r).raw) + " 分</span>" : "") +
        '<span>' + tokens(r) + ' Token</span><span>' + cost(r) +
        '</span><span>' + detail.calls.length + ' 次调用</span></div><div class="detail-content"></div>';
      unmount = mountDetail(body.lastElementChild, detail, r);
    } catch {
      if (signal.aborted) return;
      body.innerHTML = '轨迹加载失败。<button id="retry">重试</button>';
      $("retry").onclick = () => show(r);
    }
  }
  function list(id) {
    $("traces").querySelector(".warning")?.remove();
    picker.value = id;
    const cells = runs.get(id);
    if (!cells) {
      $("summary").textContent = "该运行不在当前评测记录中，请重新选择实验。";
      $("evals").replaceChildren();
      $("filters").replaceChildren();
      return;
    }
    const [r] = cells;
    const tasks = Object.keys(prompts);
    const sum = totals(cells);
    const active = r.state === "active" ? "评测中 · " : "";
    // 计分运行显示总分、原始分与红线归零题数，旧版通过制显示通过/未通过题数
    const totalsHtml = sum.scored
      ? active + tasks.length + ' 道 eval　<span class="passed">总分 ' + formatScore(sum.earned) + " / " +
        formatScore(sum.possible) + "（" + percent(sum.ratio * 100) + "）</span>" +
        (sum.zeroed ? '　<span class="muted">原始 ' + formatScore(sum.raw) + "（" + percent(sum.rawRatio * 100) + "）</span>" +
          '　<span class="failed">' + sum.zeroed + " 题红线归零</span>" : "") +
        scoreBar(sum.ratio, sum.rawRatio)
      : active + tasks.length + ' 道 eval　<span class="passed">' + sum.passed + ' 通过</span>　<span class="failed">' +
        sum.failed + " 未通过</span>";
    $("summary").innerHTML = '<div><h2>' + esc(r.experiment) + '</h2><div class="meta">' +
      esc(experiment(r)) + ' · ' + dateText(r.date) + ' · ' + id.slice(0,8) +
      '</div></div><div class="totals">' + totalsHtml + '</div>';
    const counts = filterCounts(cells);
    if (!counts.some(c => c.filter === filter)) filter = "all";
    sync(id);
    $("filters").innerHTML = counts.map(c => '<button type="button" data-filter="' + c.filter + '" aria-pressed="' +
      (c.filter === filter) + '">' + c.label + ' <span>' + (c.filter === "all" ? tasks.length : c.count) + "</span></button>").join("");
    const rows = tasks.flatMap((task, i) => {
      const cell = cells.find(c => c.task === task);
      if (filter !== "all" && !(cell && matchesFilter(cell, filter))) return [];
      const label = "pilot/" + task;
      const action = cell ? '<button type="button" data-key="' + esc(cell.key) + '" aria-haspopup="dialog" aria-label="查看' +
        esc(label) + '轨迹">查看轨迹 <span>›</span></button>' : "-";
      return ['<tr><td>' + String(i + 1).padStart(2, "0") + '</td><th scope="row"><code>' + esc(label) + '</code><p>' + esc(prompts[task]) + '</p></th>' +
        '<td>' + (cell ? resultCell(cell) : "-") + '</td><td>' + durationCell(cell) +
        '</td><td>' + tokens(cell) + (cell?.tokens == null ? "" : '<span class="unit"> Token</span>') + '</td><td>' + cost(cell) + '</td><td>' + action + '</td></tr>'];
    });
    const empty = rows.length ? "" : '<tr><td colspan="7" class="no-match">没有符合筛选条件的 eval</td></tr>';
    $("evals").innerHTML = '<table><thead><tr><th>#</th><th>Eval</th><th>' + (sum.scored ? "得分" : "结果") + '</th><th>耗时</th>' +
      '<th>Token</th><th>花销</th><th>Trace</th></tr></thead><tbody>' + rows.join("") + empty + '</tbody></table>';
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
  else if (key && runs.has(initial)) $("summary").insertAdjacentHTML("afterend", '<p class="warning">该次执行已不可用。</p>');
}
if (records.length) start();
