const $ = id => document.getElementById(id);
const { records, prompts, revision, chartScopes, defaultScope, modelScope } = JSON.parse($("trace-index").textContent);
const names = {
  handoff: "调班查询", tasks: "同步待办", outline: "交接清单", tag: "标记决策", research: "研究笔记",
  media: "电影笔记", event: "日记事件", query: "项目与设备", "read-later": "稍后读",
  "mixin-tag": "补充联系人", "fact-check": "核对旧信息", weekly: "周报框架", cleanup: "整理笔记",
  "missing-entity": "缺失信息", "error-guard": "归档防误改",
};
const stateLabels = { passed: "通过", failed: "未通过", error: "异常", unknown: "未知", completed: "完成" };
const symbol = { passed: "✓", failed: "×", error: "!", unknown: "?", completed: "✓" };
function icon(state) {
  return '<span class="state ' + state + '" role="img" aria-label="' + stateLabels[state] + '">' + symbol[state] + '</span>';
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
const version = r => r.version === "lui" ? "LUI " + revision : "Logseq " + r.version;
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

function copyButton(label) {
  return '<button type="button" class="copy-trace" aria-label="复制' + label + '">复制</button>';
}

function renderCall(call, index) {
  const status = verdict(call.state) + (Number.isSafeInteger(call.exitCode)
    ? '<span class="exit-code">退出码 ' + call.exitCode + '</span>' : "");
  if (!("command" in call || "output" in call)) {
    const input = call.inputTerms?.length ? " · " + call.inputTerms.join("、") : "";
    const output = call.outputTerms?.length ? "返回提及 " + call.outputTerms.join("、") : "";
    const notes = [output, call.truncated && "输入已截断", call.outputTruncated && "输出已截断"].filter(Boolean);
    return '<li><div class="tool"><strong>' + esc(call.actions.join(" · ") + input) +
      '</strong>' + status + '</div><p>' + esc(notes.join(" · ")) + '</p></li>';
  }
  const shell = call.tool === "command_execution" || call.tool === "shell";
  const label = shell ? "Shell" : call.tool || "工具调用";
  const input = call.command ? '<pre dir="ltr"><code>' + esc(call.command) + '</code></pre>' : '<p>未记录输入</p>';
  const outputNote = call.outputTruncated ? " · 输出已截断" : "";
  const output = call.output
    ? '<details class="output" data-call="' + index + '"><summary>输出' + outputNote +
      '</summary><div class="output-body">' + copyButton("输出") + '<pre dir="ltr" tabindex="0"></pre></div></details>'
    : '<p>' + (call.output == null ? "未记录结果" : "无输出") + outputNote + '</p>';
  return '<li class="tool-call"><div class="tool"><strong>' + esc(label) +
    (call.truncated ? " · 输入已截断" : "") + '</strong>' + status +
    (call.command ? copyButton(shell ? "命令" : "输入") : "") + '</div>' + input + output + '</li>';
}

function renderDetail(record, detail) {
  const { calls, messages, checks, spans } = detail;
  const events = messages.map(m => {
    const user = m.role === "user";
    const label = user ? "第 " + m.turn + " 轮 · 用户" : "Agent";
    const content = m.text ?? (user ? (m.prompt ?? "题面未核实") :
      (m.terms?.length ? "提及 " + m.terms.join("、") : "未记录回复"));
    return { sequence: m.sequence, html: '<li class="message ' + (user ? "user" : "assistant") +
      '"><div class="tool"><b>' + label + (m.truncated ? " · 消息已截断" : "") + '</b>' +
      (m.text ? copyButton("消息") : "") + '</div><p>' + esc(content) + '</p></li>' };
  });
  calls.forEach((call, index) => events.push({ sequence: call.sequence, html: renderCall(call, index) }));
  const timeline = events.sort((a,b) => a.sequence - b.sequence).map(e => e.html).join("");
  const grading = checks.map(c => '<li>' + icon(c.state) + '<div>' + esc(c.name) +
    (c.reason ? '<p class="failed">' + esc(c.reason) + '</p>' : '') + '</div></li>').join("");
  const timing = spans.map(s => '<li><span>+' + seconds(s.start) + '</span><strong>' + esc(s.name) +
    (s.completed ? "" : " · 异常") + '</strong><span>' + seconds(s.duration) + '</span></li>').join("");
  return '<div class="metrics">' + verdict(record.verdict) + '<span>' + duration(record.duration) +
    '</span><span>' + tokens(record) + ' Token</span><span>' + cost(record) +
    '</span><span>' + calls.length + ' 次调用</span></div>' +
    '<div class="detail-content"><h3>执行过程</h3>' +
    (detail.truncated ? '<p class="hint">部分执行记录已截断。</p>' : "") + '<ol class="timeline">' +
    (timeline || '<li>暂无执行记录</li>') + '</ol><h3>判分依据</h3><ul class="checks">' +
    (grading || "<li>暂无检查记录</li>") + '</ul>' +
    (timing ? '<details><summary>运行阶段与耗时</summary><ol class="timings">' + timing + '</ol></details>' : "") +
    '</div>';
}

function start() {
  const picker = $("experiment");
  const dialog = $("trace-dialog");
  const body = $("trace-body");
  body.addEventListener("click", async event => {
    const button = event.target.closest(".copy-trace");
    if (!button) return;
    const source = button.closest(".output-body, .tool-call, .message").querySelector("pre, p");
    try {
      await navigator.clipboard.writeText(source.textContent);
      button.textContent = "已复制";
    } catch {
      window.getSelection()?.selectAllChildren(source);
      button.textContent = "已选中";
    }
    setTimeout(() => { button.textContent = "复制"; }, 1500);
  });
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
  function sync(id, key) {
    url.searchParams.set("run", id);
    if (key) url.searchParams.set("attempt", key);
    else url.searchParams.delete("attempt");
    history.replaceState(null, "", url);
  }
  async function show(r) {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    sync(r.run, r.key);
    $("trace-title").textContent = names[r.task] + " · pilot/" + r.task;
    $("trace-meta").textContent = experiment(r) + " · " + r.run.slice(0,8);
    body.textContent = "正在读取轨迹…";
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    try {
      if (!cache.has(r.key)) {
        const res = await fetch("./" + encodeURIComponent(r.key) + ".json", { signal });
        if (!res.ok) throw new Error();
        cache.set(r.key, await res.json());
      }
      if (signal.aborted) return;
      const detail = cache.get(r.key);
      body.innerHTML = renderDetail(r, detail);
      // Long tool outputs only enter the DOM when opened.
      for (const panel of body.querySelectorAll("details.output")) {
        panel.addEventListener("toggle", () => {
          panel.querySelector("pre").textContent = detail.calls[panel.dataset.call].output;
        }, { once: true });
      }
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
      return;
    }
    sync(id);
    const [r] = cells;
    const tasks = Object.keys(prompts);
    const passed = cells.filter(cell => cell.verdict === "passed").length;
    $("summary").innerHTML = '<div><h2>' + esc(r.experiment) + '</h2><div class="meta">' +
      esc(experiment(r)) + ' · ' + dateText(r.date) + ' · ' + id.slice(0,8) +
      '</div></div><div class="totals">' + (r.state === "active" ? "评测中 · " : "") +
      tasks.length + ' 道 eval　<span class="passed">' + passed + ' 通过</span>　<span class="failed">' +
      cells.filter(cell => cell.verdict === "failed").length + ' 未通过</span></div>';
    const rows = tasks.map((task, i) => {
      const cell = cells.find(c => c.task === task);
      const label = names[task] ?? task;
      const action = cell ? '<button type="button" data-key="' + esc(cell.key) + '" aria-haspopup="dialog" aria-label="查看' +
        esc(label) + '轨迹">查看轨迹 <span>›</span></button>' : "-";
      return '<tr><td>' + String(i + 1).padStart(2, "0") + '</td><th scope="row"><b>' + esc(label) +
        '</b><code>pilot/' + esc(task) + '</code><p>' + esc(prompts[task]) + '</p></th>' +
        '<td>' + (cell ? verdict(cell.verdict) : "-") + '</td><td>' + duration(cell?.duration) +
        '</td><td>' + tokens(cell) + (cell?.tokens == null ? "" : '<span class="unit"> Token</span>') + '</td><td>' + cost(cell) + '</td><td>' + action + '</td></tr>';
    });
    $("evals").innerHTML = '<table><thead><tr><th>#</th><th>Eval</th><th>结果</th><th>耗时</th>' +
      '<th>Token</th><th>花销</th><th>Trace</th></tr></thead><tbody>' + rows.join("") + '</tbody></table>';
  }
  $("evals").onclick = event => {
    const button = event.target.closest("tr")?.querySelector("button[data-key]");
    if (button) show(runs.get(picker.value).find(r => r.key === button.dataset.key));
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
