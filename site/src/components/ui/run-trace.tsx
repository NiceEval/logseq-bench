// TUFFUI Run Trace, adapted for completed NiceEval spans. See LICENSE.
import { useEffect, useRef, useState } from "react";
import { formatMs, lengthMs, type TraceSpan } from "../timing-model";
import { t } from "../trace-messages";

/** Row per span: one below its parent, pushed further down while it overlaps a sibling. */
function lanes(spans: TraceSpan[], minDuration: number) {
  const row = new Map<string, number>();
  const taken: { row: number; from: number; to: number }[] = [];
  const place = (parentId: string | undefined, min: number) => {
    for (const s of spans
      .filter((x) => x.parentId === parentId)
      .sort((a, b) => a.startMs - b.startMs)) {
      const to = Math.max(s.endMs, s.startMs + minDuration);
      let r = min;
      while (taken.some((t) => t.row === r && t.from < to && s.startMs < t.to)) r++;
      taken.push({ row: r, from: s.startMs, to });
      row.set(s.id, r);
      place(s.id, r + 1);
    }
  };
  place(undefined, 0);
  return row;
}

export function RunTrace({ spans, elapsedMs }: { spans: TraceSpan[]; elapsedMs: number }) {
  const [zoomId, setZoomId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setBoxWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const byId = new Map(spans.map(s => [s.id, s]));
  const parent = (s: TraceSpan) => s.parentId ? byId.get(s.parentId) : undefined;
  const zoom = zoomId ? byId.get(zoomId) : undefined;
  const from = zoom?.startMs ?? 0;
  const to = Math.max(zoom?.endMs ?? elapsedMs, from + 1);
  const lane = lanes(spans, (to - from) * 4 / Math.max(1, boxWidth));
  const inside = (s: TraceSpan): boolean => !zoom || s === zoom || (!!parent(s) && inside(parent(s)!));
  const visible = spans.filter(inside);
  const top = zoom ? lane.get(zoom.id)! : 0;
  const rows = Math.max(1, ...visible.map(s => lane.get(s.id)! - top + 1));
  const pct = (ms: number) => (ms - from) / (to - from) * 100;
  const trail: TraceSpan[] = [];
  for (let s = zoom; s; s = parent(s)) trail.unshift(s);
  const focus = (hoverId && byId.get(hoverId)) || zoom;
  function zoomTo(s?: TraceSpan) {
    setHoverId(null);
    setZoomId(s?.id ?? null);
  }

  return <div className="flame" onKeyDown={e => {
    if (e.key === "Escape" && zoom) {
      e.preventDefault();
      zoomTo(parent(zoom));
      box.current?.focus();
    }
  }}>
    <div className="zoom-path" aria-label={t.zoomPath}>
      <button onClick={() => zoomTo()}>{t.fullTrace}</button>
      {trail.map(s => <span key={s.id}> › <button onClick={() => zoomTo(s)}>{s.name}</button></span>)}
    </div>
    <div className="flame-scale">{[from, (from + to) / 2, to].map(ms =>
      <span key={ms}>{formatMs(ms)}</span>)}</div>
    <div ref={box} tabIndex={-1} className="flame-box" style={{ height: rows * 31 }}
      onPointerLeave={() => setHoverId(null)}>
      {visible.map(s => {
        const left = Math.max(pct(s.startMs), 0);
        const width = Math.max(0, Math.min(pct(s.endMs), 100) - left);
        const px = width / 100 * boxWidth;
        const duration = formatMs(lengthMs(s));
        const error = s.status === "error";
        const short = s.kind === "agent" ? "Codex" : s.kind === "finish" ? t.finish : "";
        const label = px >= 16 + 12 * s.name.length ? s.name : !s.parentId || s.kind === "agent" ? short : "";
        return <button type="button" key={s.id} data-kind={s.kind} data-error={error}
          style={{ left: `min(${left}%, 100% - 4px)`, width: width + "%", top: (lane.get(s.id)! - top) * 31 }}
          onClick={() => zoomTo(s === zoom ? parent(s) : s)}
          onPointerEnter={() => setHoverId(s.id)} onFocus={() => setHoverId(s.id)} onBlur={() => setHoverId(null)}
          aria-label={[s.name, duration, error && t.error, s === zoom ? t.zoomOut : t.zoomIn].filter(Boolean).join(t.separator)}>
          {px > 42 && label && <span>{error && "! "}{label}</span>}
          {px > 95 + s.name.length * 12 && <small>{duration}</small>}
        </button>;
      })}
    </div>
    <div className="flame-info">{focus
      ? <>{focus.name}　{formatMs(focus.startMs)} – {formatMs(focus.endMs)}　{t.total} {formatMs(lengthMs(focus))}
        {focus.status === "error" && " · " + t.error}</>
      : t.zoomHint}</div>
  </div>;
}
