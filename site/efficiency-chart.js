import { defineChart, dot } from "@tanstack/charts";
import { mountChart } from "@tanstack/charts/dom";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scaleOrdinal } from "@tanstack/charts/scales/ordinal";
import { tooltip } from "@tanstack/charts/tooltip";
import { domain, placeLabels } from "./efficiency.js";
import { dashboard as t } from "./src/dashboard-messages.ts";

function axis(values, format, vertical = false, percentage = vertical) {
  return {
    scale: scaleLinear().domain(domain(values, percentage)),
    reverse: !vertical,
    grid: { stroke: "var(--line)", strokeOpacity: vertical ? 1 : .55, strokeDasharray: "3 5" },
    axis: {
      line: false,
      ticks: { line: false, size: 0, padding: 10, spacing: vertical ? 46 : 88, format },
      tickLabels: { fontSize: 13, opacity: 1 },
    },
  };
}

function positionLabels({ scene, interaction }) {
  const labels = scene.points.map(point => {
    const { tr, label, color, rate } = point.datum;
    const link = document.createElement("a");
    link.href = tr.querySelector("a").href;
    link.className = "ref";
    link.textContent = label;
    link.style.color = color;
    link.setAttribute("aria-label", t.point(label, rate));
    link.tabIndex = -1;
    link.onpointerenter = tr.onpointerenter = tr.onfocusin = () => interaction.setControlledFocus(point);
    link.onpointerleave = tr.onpointerleave = tr.onfocusout = () => interaction.setControlledFocus(null);
    return link;
  });
  document.getElementById("plot-labels").replaceChildren(...labels);
  const sizes = labels.map((link, i) => ({
    x: scene.points[i].x, y: scene.points[i].y, w: link.offsetWidth, h: link.offsetHeight,
  }));
  const positions = placeLabels(sizes, scene.width, scene.chart.y + scene.chart.height, scene.chart.x);
  positions.forEach((pos, i) => {
    if (!pos) labels[i].hidden = true;
    else Object.assign(labels[i].style, { top: pos.top + "px", left: pos.left + "px" });
  });
}

export function scatter(data, format, yFormat = v => v + "%", percentage = true) {
  const x = axis(data.map(d => d.x), format, false, false);
  const y = axis(data.map(d => d.y), yFormat, true, percentage);
  return defineChart({
    chart: ({ width, height }) => {
      // Nested dots keep both colors visible when runs land a few pixels apart.
      const px = x.scale.copy().range([0, width]);
      const py = y.scale.copy().range([0, height]);
      const radius = d => data.slice(data.indexOf(d) + 1).some(other =>
        Math.hypot(px(d.x) - px(other.x), py(d.y) - py(other.y)) < 10) ? 11 : 7;
      return {
        marks: [dot(data, { key: "id", x: "x", y: "y", color: "id", r: radius,
          stroke: "#01222a", strokeWidth: 2 })],
        color: { scale: scaleOrdinal(data.map(d => d.id), data.map(d => d.color)) },
        scales: { x, y },
        theme: { muted: "var(--muted)", foreground: "var(--muted)" },
        margin: { top: 20, right: 30 },
      };
    },
    focusRing: { radius: 13, fill: "none", strokeWidth: 1.5 },
    maxFocusDistance: 16,
    tooltip: {
      // Leave room for the name above or below a tied point.
      use: tooltip, placement: ["bottom", "top"], offset: 44,
      anchor: ([{ x, y }], { surface }) => {
        // On narrow screens keep the card on the same side as its point.
        if (surface.width >= 380) return { x, y };
        const side = Math.sign(x - surface.width / 2);
        return { x: x + side * 32, y };
      },
      content: ([{ datum }]) => ({
        title: datum.label, color: datum.color,
        rows: [{ label: t.passRate, value: datum.rate }, ...datum.details],
      }),
    },
  });
}

export function renderChart(host, data, label, format, yFormat, percentage = true) {
  const options = {
    ariaLabel: t.chart(label),
    definition: scatter(data, format, yFormat, percentage),
    onRender: positionLabels,
    onFocusChange(point) {
      for (const d of data) d.tr.classList.toggle("highlight", point?.datum === d);
    },
    onSelect(point) {
      point?.datum.tr.querySelector("a").click();
    },
  };
  if (!host) return mountChart(document.getElementById("plot"), options);
  host.update(options);
  return host;
}
