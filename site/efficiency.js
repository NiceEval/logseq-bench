export const metrics = {
  cost: { key: "totalCostUsd", label: "总花销", direction: "花销更低" },
  tokens: { key: "totalTokens", label: "总 Token", direction: "Token 更少" },
  speed: { key: "totalDurationMs", label: "总耗时", direction: "耗时更短" },
  agent: { key: "totalAgentMs", label: "Agent 耗时", direction: "Agent 耗时更短" },
};

export function availableAxes({ rows }) {
  return Object.keys(metrics).filter(axis => rows.filter(row => {
    const scores = row.history[row.selected]?.scores;
    return Number.isFinite(scores?.total) && Number.isFinite(scores[metrics[axis].key]);
  }).length >= 2);
}

export function domain(values, percentage = false) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * .2, percentage ? 5 : (max || 1) * .04);
  return [Math.max(0, min - padding), Math.min(percentage ? 100 : Infinity, max + padding)];
}

// Keep the dots at their real coordinates, even when two runs tie.
export function placeLabels(points, width, height, left) {
  const occupied = points.map(({ x, y }) => ({ x: x - 10, y: y - 10, w: 20, h: 20 }));
  return points.map(({ x, y, w, h }) => {
    const start = Math.max(left, Math.min(x - w / 2, width - w));
    for (const dy of [-h - 12, 12, -2 * h - 16, h + 16]) {
      const top = y + dy;
      if (top < 0 || top + h > height || start + w > width) continue;
      if (occupied.some(b => start < b.x + b.w + 2 && start + w + 2 > b.x &&
          top < b.y + b.h + 2 && top + h + 2 > b.y)) continue;
      occupied.push({ x: start, y: top, w, h });
      return { left: start, top };
    }
    return null;
  });
}
