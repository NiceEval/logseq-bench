// Runs have already been filtered by fixture and experiment on the host.
{
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const data = JSON.parse($("#scores-data").textContent);
  const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const model = $("#model");
  const palette = { "2.0.3": "#8ea4c8", "2.0.4": "#f29e61", lui: "#55d6be" };
  let activeAxis = "cost";

  const group = () => data.groups[model.selectedIndex];
  const selected = row => row.history[row.selected];
  const points = (row, key) => selected(row)?.scores[key] ?? null;
  const percent = n => n == null ? "—" : Number(n.toFixed(1)) + "%";
  const formatSpeed = ms => {
    if (ms == null) return "—";
    const s = ms / 1000;
    return s >= 60 ? Math.floor(s / 60) + "m " + Math.round(s % 60) + "s" : s.toFixed(1) + "s";
  };
  const formatTokens = n => n == null ? "—" : n >= 1_000_000 ? (n / 1_000_000).toFixed(2) + "M" : n >= 1000 ? Math.round(n).toLocaleString("en-US") : String(Math.round(n));
  const formatCost = usd => usd == null ? "—" : "$" + usd.toFixed(usd >= 1 ? 2 : 3);

  for (const entry of data.groups) model.add(new Option(entry.model + " " + entry.reasoning));

  function showModel() {
    renderRanking();
    plot();
  }

  function renderRanking() {
    const currentGroup = group();
    const modelLabel = esc(currentGroup.model + " (" + currentGroup.reasoning + ")");
    const rows = currentGroup.rows.map((row, i) => ({ row, i, total: points(row, "total") }));
    rows.sort((a, b) => (b.total ?? -1) - (a.total ?? -1) || b.i - a.i);
    let rank;
    const header = ["#", "Logseq", "模型", "通过率", "总花销", "总 Token", "总耗时"];
    $("#ranking").innerHTML = '<table><thead><tr>' + header.map(h => '<th scope="col">' + h + '</th>').join("") +
      '</tr></thead><tbody>' + rows.map(({ row, i, total }, index) => {
        if (!index || rows[index - 1].total !== total) rank = index + 1;
        const note = total === null ? (row.history.length ? "未完整" : "待评测") : percent(total);
        const color = palette[row.version] || "#55d6be";
        return '<tr data-row="' + i + '"><td>' + (total === null ? "—" : rank) + '</td><th scope="row">' +
          esc(row.label) + '<span class="dot" style="background:' + color + '"></span></th>' +
          '<td>' + modelLabel + '</td>' +
          '<td class="' + (total === null ? "pending" : "earned") + '">' + note + '</td>' +
          '<td>' + formatCost(points(row, "totalCostUsd")) + '</td>' +
          '<td>' + formatTokens(points(row, "totalTokens")) + '</td>' +
          '<td>' + formatSpeed(points(row, "totalDurationMs")) + '</td></tr>';
      }).join("") + '</tbody></table>';
  }

  // CursorBench-inspired Score vs Efficiency scatter/line plot.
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

    const W = 760, H = 260, L = 58, R = 720, T = 26, B = 212;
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
      ? [1, 0.75, 0.5, 0.25, 0].map(frac => {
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
      const color = palette[row.version] || "#55d6be";
      path += (path ? "L" : "M") + px + " " + py;
      return '<g text-anchor="middle">' +
        '<circle cx="' + px + '" cy="' + py + '" r="5.5" fill="' + color + '"/>' +
        '<text class="mark" fill="' + color + '" x="' + px + '" y="' + (py - 12) + '">' + esc(row.label) + ' ' + percent(s) + '</text></g>';
    }).join("");

    const axisCaption = '<text x="' + ((L + R) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + axis.label + '</text>';
    const summary = rows.map((r, i) => r.label + " " + (scores[i] == null ? "待评测" : percent(scores[i]))).join("，");
    $("#plot").innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(summary) + '">' +
      yTicks + xTicks + '<path d="' + path + '"/>' + marks + axisCaption + '</svg>' +
      (scoredCount ? "" : '<span>暂无完整成绩</span>');
  }

  for (const btn of $$(".axis-tab")) {
    btn.onclick = () => {
      activeAxis = btn.dataset.axis;
      for (const other of $$(".axis-tab")) {
        const isActive = other === btn;
        other.classList.toggle("active", isActive);
        other.setAttribute("aria-selected", String(isActive));
      }
      plot();
    };
  }

  model.onchange = showModel;
  showModel();
}
