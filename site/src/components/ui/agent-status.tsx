// TUFFUI Agent Status for recorded steps, without the live timer. See LICENSE.
import { useState } from "react";
import { buildTiming, formatMs, lengthMs, type Timing, type TraceSpan } from "../timing-model";
import { RunTrace } from "./run-trace";
import { t } from "../trace-messages";

function Step({ span, steps }: { span: TraceSpan; steps: TraceSpan[] }) {
  const children = steps.filter(s => s.parentId === span.id);
  const content = <>
    <span>{span.name}{span.status === "error" && <b className="failed"> · {t.error}</b>}</span>
    <time>+{formatMs(span.startMs)}</time><strong>{formatMs(lengthMs(span))}</strong>
  </>;
  return <li data-kind={span.kind}>
    {children.length ? <details>
      <summary>{content}</summary>
      <ol>{children.map(s => <Step key={s.id} span={s} steps={steps} />)}</ol>
    </details> : <div>{content}</div>}
  </li>;
}

export function AgentStatus({ spans, duration }: { spans: Timing[]; duration: number | null }) {
  const [flame, setFlame] = useState(false);
  const { elapsedMs, groups, steps, agentMs, prepareMs } = buildTiming(spans);
  const recordedMs = duration ?? (elapsedMs > 0 ? agentMs : null);
  if (!elapsedMs && !steps.some(s => s.status === "error")) {
    return recordedMs == null ? null : <div className="timing-note">{t.noTiming(formatMs(recordedMs))}</div>;
  }
  const scale = Math.max(elapsedMs, 1);
  return <section aria-label={t.timing} className="run-timing">
    <div className="timing-heading">
      <div>{t.fullTrace} <strong>{formatMs(elapsedMs)}</strong>
        {prepareMs != null && <span>{t.setup} <strong className="prepare">{formatMs(prepareMs)}</strong></span>}
        {agentMs != null && <span>{t.agentExec} <strong>{formatMs(agentMs)}</strong></span>}</div>
      <div className="timing-view" role="group" aria-label={t.timingView}>
        <button aria-pressed={!flame} onClick={() => setFlame(false)}>{t.stages}</button>
        <button aria-pressed={flame} onClick={() => setFlame(true)}>{t.flame}</button>
      </div>
    </div>
    {flame ? <RunTrace spans={[...groups, ...steps]} elapsedMs={elapsedMs} /> : <>
      <div className="stage-strip" aria-hidden="true">
        {groups.map(g => <i data-kind={g.kind} key={g.id} style={{
          left: g.startMs / scale * 100 + "%", width: lengthMs(g) / scale * 100 + "%",
        }} />)}
      </div>
      {groups.map(g => {
        const children = steps.filter(s => s.parentId === g.id);
        return <details className="stage" data-kind={g.kind} key={g.id}>
          <summary>
            <i aria-hidden="true" /><span>{g.name}{g.status === "error" && <b className="failed"> · {t.error}</b>}</span>
            <strong>{formatMs(lengthMs(g))}</strong>
            <span className="share">{Math.round(lengthMs(g) / scale * 100)}%</span>
          </summary>
          <div className="steps">
            <div><span>{t.step}</span><span>{t.start}</span><span>{t.duration}</span></div>
            <ol>{children.map(s => <Step key={s.id} span={s} steps={steps} />)}</ol>
            {!children.length && t.noSteps}
          </div>
        </details>;
      })}
    </>}
    {recordedMs != null && elapsedMs !== recordedMs &&
      <div className="timing-note">{t.timingNote(formatMs(recordedMs))}</div>}
  </section>;
}
