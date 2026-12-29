// Runs have already been filtered by fixture and experiment on the host.
{
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const data = JSON.parse($("#scores-data").textContent);
  const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const model = $("#model");
  const palette = { "2.0.3": "#8ea4c8", "2.0.4": "#f29e61", lui: "#55d6be" };
  let activeAxis = "cost";

  const traceLink = $("nav a[href$='/traces/']");
  const tracePath = traceLink.href;
  const tabs = $$(".comparison-tabs button");
  let byModel = false;
  const entries = () => byModel ? data.models : data.groups;
  const group = () => entries()[model.selectedIndex];
  const colorFor = (row, i) => byModel
    ? ["#55d6be", "#f29e61", "#8ea4c8", "#df9fce", "#e9cf7c"][i % 5] : palette[row.version];
  const scope = entry => byModel ? entry.reasoning : entry.model + "/" + entry.reasoning;
  const selected = row => row.history[row.selected];
  const points = (row, key) => selected(row)?.scores[key] ?? null;
  const percent = n => n == null ? "-" : Number(n.toFixed(1)) + "%";
  const formatSpeed = ms => {
    if (ms == null) return "-";
    const s = ms / 1000;
    return s >= 60 ? Math.floor(s / 60) + "m " + Math.round(s % 60) + "s" : s.toFixed(1) + "s";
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
    $("#scope-label").textContent = byModel ? "LUI 版本与推理强度" : "模型与推理强度";
    model.disabled = entries().length === 1;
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
    history.replaceState(null, "", url);
    const traces = new URL(tracePath);
    if (byModel) traces.searchParams.set("compare", "models");
    if (model.selectedIndex > 0) traces.searchParams.set("scope", model.value);
    traceLink.href = traces.href;
    renderRanking();
    plot();
  }

  function renderRanking() {
    const currentGroup = group();
    const rows = currentGroup.rows.map((row, i) => ({ row, i, total: points(row, "total") }));
    rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || a.i - b.i);
    let rank;
    const header = ["#", byModel ? "模型" : "Logseq", "通过率", "总花销", "总 Token", "总耗时", "执行轨迹"];
    $("#ranking").innerHTML = '<table><thead><tr>' + header.map(h => '<th scope="col">' + h + '</th>').join("") +
      '</tr></thead><tbody>' + rows.map(({ row, i, total }, index) => {
        if (!index || rows[index - 1].total !== total) rank = index + 1;
        const note = total === null ? (row.history.length ? "未完整" : "-") : percent(total);
        const color = colorFor(row, i);
        const run = selected(row) ?? row.history[0];
        const url = new URL(traceLink.href);
        if (run) url.searchParams.set("run", run.id);
        const link = run ? '<a href="' + esc(url.pathname + url.search) + '" aria-label="查看 ' +
          esc(row.label) + ' 的执行轨迹"><span class="ref">Trace</span></a>' : "-";
        return '<tr data-row="' + i + '"><td>' + (total === null ? "-" : rank) + '</td><th scope="row">' +
          '<span class="dot" style="background:' + color + '"></span>' + esc(row.label) + '</th>' +
          '<td class="' + (total === null ? "pending" : "earned") + '">' + note + '</td>' +
          '<td>' + formatCost(points(row, "totalCostUsd")) + '</td>' +
          '<td>' + formatTokens(points(row, "totalTokens")) + '</td>' +
          '<td>' + formatSpeed(points(row, "totalDurationMs")) + '</td><td>' + link + '</td></tr>';
      }).join("") + '</tbody></table>';
  }

  // CursorBench-inspired Score vs Efficiency scatter/line plot.
  const narrowPlot = matchMedia("(max-width: 620px)");
  narrowPlot.addEventListener("change", plot);
  function plot() {
    const { rows } = group();
    const axisMap = {
      cost: { key: "totalCostUsd", fmt: v => formatCost(v), label: "总花销" },
      tokens: { key: "totalTokens", fmt: v => v >= 1_000_000 ? (v / 1_000_000).toFixed(1) + "M" : v >= 1000 ? (v / 1000).toFixed(0) + "k" : String(Math.round(v)), label: "总 Token" },
      speed: { key: "totalDurationMs", fmt: v => formatSpeed(v), label: "总耗时" },
    };
    const axis = axisMap[activeAxis];
    const scores = rows.map(row => points(row, "total"));
    const xVals = rows.map(row => points(row, axis.key));
    const scoredCount = scores.filter(v => v !== null).length;
    const hasX = xVals.some(v => v !== null && v > 0);
    const maxX = hasX ? Math.max(...xVals.filter(v => v !== null)) * 1.15 : 1;

    const narrow = narrowPlot.matches;
    const W = narrow ? 368 : 760, H = narrow ? 224 : 260;
    const L = narrow ? 48 : 58, R = W - 40, T = 26, B = H - 48;
    const y = n => B - (B - T) * (n / 100);
    const x = (i, val) => {
      if (hasX && val != null) return R - (R - L) * (val / maxX);
      return rows.length === 1 ? (L + R) / 2 : L + ((R - L) * i) / (rows.length - 1);
    };

    const yTicks = [0, 25, 50, 75, 100].map(n =>
      '<text x="' + (L - 10) + '" y="' + (y(n) + 4) + '" text-anchor="end">' + n + '%</text>' +
      '<line x1="' + L + '" x2="' + R + '" y1="' + y(n) + '" y2="' + y(n) + '"/>'
    ).join("");

    const xTicks = hasX
      ? (narrow ? [1, 0.5, 0] : [1, 0.75, 0.5, 0.25, 0]).map(frac => {
          const val = maxX * frac;
          const px = R - (R - L) * frac;
          return '<text x="' + px + '" y="' + (B + 22) + '" text-anchor="middle">' + esc(axis.fmt(val)) + '</text>';
        }).join("")
      : rows.map((row, i) => '<text x="' + x(i, null) + '" y="' + (B + 22) + '" text-anchor="middle">' + esc(row.label) + '</text>').join("");

    let path = "";
    const marks = rows.map((row, i) => {
      const s = scores[i];
      if (s === null) return "";
      const px = x(i, xVals[i]);
      const py = y(s);
      const color = colorFor(row, i);
      path += (path ? "L" : "M") + px + " " + py;
      return '<g text-anchor="' + (px < L + 95 ? "start" : px > R - 95 ? "end" : "middle") + '">' +
        '<circle cx="' + px + '" cy="' + py + '" r="5.5" fill="' + color + '"/>' +
        '<text class="mark" fill="' + color + '" x="' + px + '" y="' + (py - 12) + '">' + esc(row.label) + ' ' + percent(s) + '</text></g>';
    }).join("");

    const axisCaption = '<text x="' + ((L + R) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + axis.label + '</text>';
    const summary = rows.map((r, i) => r.label + " " + (scores[i] == null ? "-" : percent(scores[i]))).join("，");
    $("#plot").innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(summary) + '">' +
      yTicks + xTicks + '<path d="' + path + '"/>' + marks + axisCaption + '</svg>' +
      (scoredCount ? "" : '<span>暂无完整成绩</span>');

    // Work in SVG coordinates so tied scores remain legible at any viewport.
    const occupied = $$("#plot circle").map(circle => circle.getBBox());
    for (const mark of $$("#plot .mark")) {
      const box = mark.getBBox();
      const dx = Math.max(L - box.x, Math.min(0, R - box.x - box.width));
      const dy = [0, 32, -18, 50, -36, 68].find(offset => {
        const left = box.x + dx, top = box.y + offset;
        return top >= 0 && top + box.height <= B + 4 && occupied.every(other =>
          left > other.x + other.width + 3 || left + box.width + 3 < other.x ||
          top > other.y + other.height + 2 || top + box.height + 2 < other.y);
      }) ?? 0;
      mark.setAttribute("transform", "translate(" + dx + " " + dy + ")");
      occupied.push({ x: box.x + dx, y: box.y + dy, width: box.width, height: box.height });
    }
  }

  for (const btn of $$(".axis-tab")) {
    btn.onclick = () => {
      activeAxis = btn.dataset.axis;
      for (const other of $$(".axis-tab")) {
        const isActive = other === btn;
        other.classList.toggle("active", isActive);
        other.setAttribute("aria-pressed", String(isActive));
      }
      plot();
    };
  }

  model.onchange = showModel;
  const params = new URLSearchParams(location.search);
  switchTab(params.get("compare") === "models" ? "models" : "versions", params.get("scope"));
}
