import assert from "node:assert/strict";
import test from "node:test";
import { createChartRuntime } from "@tanstack/charts/runtime";
import { availableAxes, domain, placeLabels } from "../site/efficiency.js";
import { scatter } from "../site/efficiency-chart.js";

test("each metric needs two complete observations and zero is a valid value", () => {
  const row = { selected: 0, history: [{ scores: { total: 0, totalCostUsd: 0, totalTokens: 20 } }] };
  const missing = { ...row, selected: -1 };
  assert.deepEqual(availableAxes({ rows: [row, missing] }), []);
  const other = { selected: 0, history: [{ scores: { total: 100, totalCostUsd: 1 } }] };
  assert.deepEqual(availableAxes({ rows: [row, other, missing] }), ["cost"]);
  assert.deepEqual(domain([100, 100], true), [95, 100]);
  assert.deepEqual(domain([0, 0], true), [0, 5]);
  assert.ok(domain([0, 0])[1] > 0);
});

test("the responsive scatter preserves tied scores and puts lower usage on the right", () => {
  const rows = [
    { id: 0, x: 35, y: 73.3, color: "#8ea4c8" },
    { id: 1, x: 34.8, y: 73.3, color: "#f29e61" },
    { id: 2, x: 57, y: 53.3, color: "#55d6be" },
  ];
  const runtime = createChartRuntime();
  try {
    for (const width of [294, 359, 1240]) {
      const scene = runtime.render(scatter(rows, String), { width, height: 248 });
      const [first, second, third] = scene.points;
      assert.deepEqual(scene.points.map(p => p.color), rows.map(r => r.color));
      assert.ok(third.x < first.x && first.x < second.x);
      assert.ok(third.y > first.y && first.y === second.y);
      const box = scene.chart;
      const labels = placeLabels(scene.points.map(p => ({ x: p.x, y: p.y, w: 120, h: 22 })),
        width, box.y + box.height, box.x);
      for (const label of labels) {
        assert.ok(label && label.left >= box.x && label.left + 120 <= width);
      }
      assert.ok(Math.abs(labels[0]!.top - labels[1]!.top) >= 22);
    }
  } finally {
    runtime.destroy();
  }
});
