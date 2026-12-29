const $ = id => document.getElementById(id);
const { records, revision } = JSON.parse($("trace-index").textContent);
const names = {
  handoff: "调班查询", tasks: "同步待办", outline: "交接清单", tag: "标记决策", research: "研究笔记",
  media: "电影笔记", event: "日记事件", query: "项目与设备", "read-later": "稍后读",
  "mixin-tag": "补充联系人", "fact-check": "核对旧信息", weekly: "周报框架", cleanup: "整理笔记",
  "missing-entity": "缺失信息", "error-guard": "归档防误改",
};
const versions = ["2.0.3", "2.0.4", "lui"];
const label = version => version === "lui" ? "LUI" : version;
const stateLabels = { passed: "通过", failed: "未通过", error: "异常", unknown: "未知", completed: "完成" };
const symbol = { passed: "✓", failed: "×", error: "!", unknown: "?", completed: "✓" };
function icon(state) {
  return '<span class="state ' + state + '" role="img" aria-label="' + stateLabels[state] + '">' + symbol[state] + '</span>';
}
const seconds = ms => (ms / 1000).toFixed(1) + " 秒";
function duration(ms) {
  if (ms == null) return "—";
  const s = Math.round(ms / 1000);
  return s >= 60 ? Math.floor(s / 60) + " 分 " + s % 60 + " 秒" : seconds(ms);
}
function dateText(date) {
  return date ? new Date(date).toLocaleString("zh-CN", { hour12: false }) : "时间未知";
}
function metric(name, value) {
  return '<div><dt>' + name + '</dt><dd>' + value + '</dd></div>';
}
function renderDetail(record, detail) {
  const { calls, checks, prompt, spans, truncated } = detail;
  const errors = calls.filter(c => c.state === "failed").length;
  const metrics = metric("总耗时", duration(record.duration)) +
    metric("Token", record.tokens?.toLocaleString("en-US") ?? "—") +
    metric("花销", record.cost == null ? "—" : "$" + record.cost.toFixed(3)) +
    metric("工具调用", calls.length + (truncated ? "+" : "") + (errors ? ' <small>' + errors + ' 次失败</small>' : ""));
  const timeline = calls.map((call, index) => {
    const status = call.state === "failed" ? "调用失败" : call.state === "completed" ? "完成" : "结果未知";
    const nextTurn = call.turn > 1 && call.turn !== calls[index - 1]?.turn;
    const turn = nextTurn ? '<li class="turn">第 ' + call.turn + ' 轮' +
      (call.turn === 2 && detail.followUp ? '<p>' + detail.followUp + '</p>' : "") + '</li>' : "";
    return turn + '<li><details><summary>' + icon(call.state) +
      '<span class="order">' + String(index + 1).padStart(2, "0") + '</span><strong>' +
      call.actions.join(" · ") + '</strong><span class="outcome ' + call.state + '">' + status +
      '</span></summary><div class="call-info">调用 #' + (call.sequence ?? "—") +
      (call.resultSequence == null ? "" : " → 结果 #" + call.resultSequence) + ' · ' +
      (record.version === "lui" ? "LUI HTTP" : "Logseq CLI") +
      (call.truncated ? ' · 输入已截断' : '') +
      (call.outputLength == null ? "" : '<p>返回内容 ' + call.outputLength.toLocaleString("zh-CN") +
        (call.outputTruncated ? " 字符以上（已截断）" : " 字符") + '</p>') + '</div></details></li>';
  }).join("");
  const grading = checks.map(check => '<li>' + icon(check.state) + '<div>' + check.name +
    (check.reason ? '<p class="failed">' + check.reason + '</p>' : '') + '</div></li>').join("");
  const end = Math.max(1, ...spans.map(span => span.start + span.duration));
  const timing = spans.map(span => '<li><div><span>' + span.name + (span.completed ? "" : " · 异常") +
    '</span><span>+' + seconds(span.start) + '　' + seconds(span.duration) + '</span></div>' +
    '<div class="rail"><i style="margin-left:' + span.start / end * 100 + '%;width:' +
    span.duration / end * 100 + '%"></i></div></li>').join("");
  return '<p class="request">' + (prompt ?? "未能核实本次请求的题面。") +
    '</p><dl class="metrics">' + metrics + '</dl><div class="evidence">' +
    '<section><h3>工具调用</h3><ol class="calls">' + timeline + '</ol>' +
    (calls.length ? "" : '<p>没有可展示的工具调用。</p>') + (truncated ? '<p>调用记录已截断</p>' : '') +
    '<p class="hint">仅展示识别出的操作。调用完成不代表图谱修改已通过判分。</p></section>' +
    '<section><h3>判分依据</h3><ul class="checks">' + (grading || "<li>暂无检查记录</li>") +
    '</ul></section></div>' + (timing ? '<details class="timings"><summary>运行阶段与耗时</summary>' +
    '<p>按开始时间排列，嵌套阶段的耗时有重叠。</p><ol>' + timing + '</ol></details>' : "");
}

function start() {
  const model = $("trace-model");
  const modelKey = r => r.model + " · " + r.reasoning;
  const group = () => records.filter(r => modelKey(r) === model.value);
  const find = (task, version) => group().find(r => r.task === task && r.version === version);
  const initial = new URLSearchParams(location.search).get("attempt");
  let current = records.find(r => r.key === initial) ??
    records.find(r => r.task === "handoff") ?? records[0];
  let request;
  const details = new Map();
  for (const key of new Set(records.map(modelKey))) model.add(new Option(key));
  model.value = modelKey(current);
  $("legend").innerHTML = ["passed", "failed", "error"].map(s => icon(s) + stateLabels[s]).join("");
  function matrix() {
    const tasks = Object.keys(names).filter(t => group().some(r => r.task === t));
    $("task-count").textContent = tasks.length + " 题";
    $("scope").textContent = (group().some(r => r.active) ? "评测进行中。" : "") +
      "仅展示最新运行中已发布的独立执行记录。横线表示暂无记录。";
    $("matrix").innerHTML = '<table><thead><tr><th>任务</th>' +
      versions.map(v => '<th>' + label(v) + '</th>').join("") + '</tr></thead><tbody>' +
      tasks.map(t => '<tr class="' + (t === current.task ? "selected" : "") + '"><th><button data-task="' + t + '">' +
        names[t] + '</button></th>' + versions.map(v => {
          const r = find(t, v);
          return '<td>' + (r ? '<button data-key="' + r.key + '" aria-label="' + names[t] + ' ' + label(v) +
            ' ' + stateLabels[r.verdict] + '" aria-pressed="' + (current.key === r.key) + '">' + icon(r.verdict) +
            '</button>' : "—") + '</td>';
        }).join("") + '</tr>').join("") + '</tbody></table>';
  }
  async function show(record) {
    const focused = document.activeElement;
    current = record;
    const url = new URL(location.href);
    url.searchParams.set("attempt", record.key);
    history.replaceState(null, "", url);
    matrix();
    const table = $("matrix");
    const selected = table.querySelector(".selected");
    if (selected && table.scrollHeight > table.clientHeight) {
      table.scrollTop += selected.getBoundingClientRect().top - table.getBoundingClientRect().top - table.clientHeight / 2;
    }
    $("selection").innerHTML = '<div class="task-title"><h2>' + names[record.task] +
      '</h2><span class="verdict ' + record.verdict + '">' + icon(record.verdict) + stateLabels[record.verdict] +
      '</span></div><div class="options"><div class="switches">' + versions.map(v => {
        const other = find(record.task, v);
        return '<button data-version="' + v + '" aria-pressed="' + (v === record.version) +
          '"' + (other ? "" : " disabled") + '>' + label(v) + (v === "lui" ? ' <code>' + revision + '</code>' : "") + '</button>';
      }).join("") + '</div><select aria-label="运行记录" id="run-picker"></select></div>';
    const picker = $("run-picker");
    const runs = group().filter(r => r.task === record.task && r.version === record.version);
    for (const r of runs) picker.add(new Option(dateText(r.date) + " · " + r.run.slice(0, 8) +
      (r.ordinal ? " #" + (r.ordinal + 1) : ""), r.key));
    picker.value = record.key;
    picker.title = "Run " + record.run;
    picker.disabled = runs.length === 1;
    picker.onchange = () => show(runs.find(r => r.key === picker.value));
    if (focused?.id === "run-picker") picker.focus();
    for (const attr of ["data-version", "data-key", "data-task"]) {
      if (focused?.hasAttribute(attr)) document.querySelector('[' + attr + '="' + focused.getAttribute(attr) + '"]')?.focus({ preventScroll: true });
    }
    request?.abort();
    request = new AbortController();
    const body = $("trace-body");
    if (details.has(record.key)) {
      body.innerHTML = renderDetail(record, details.get(record.key));
      return;
    }
    body.textContent = "正在读取轨迹…";
    try {
      const result = await fetch("/traces/" + record.key + ".json", { signal: request.signal });
      if (!result.ok) throw new Error();
      const detail = await result.json();
      details.set(record.key, detail);
      if (record === current) body.innerHTML = renderDetail(record, detail);
    } catch (error) {
      if (error.name !== "AbortError" && record === current) {
        body.innerHTML = '轨迹加载失败。<button id="retry">重试</button>';
        $("retry").onclick = () => show(current);
      }
    }
  }
  function selectGroup() {
    show(find(current.task, current.version) ?? group().find(r => r.task === current.task) ?? group()[0]);
  }
  model.onchange = selectGroup;
  $("matrix").onclick = event => {
    const button = event.target.closest("button");
    if (!button) return;
    const { task, key } = button.dataset;
    show(key ? group().find(r => r.key === key) : find(task, current.version) ?? group().find(r => r.task === task));
  };
  $("selection").onclick = event => {
    const button = event.target.closest("button");
    if (button) show(find(current.task, button.dataset.version));
  };
  show(current);
}
if (records.length) start();
