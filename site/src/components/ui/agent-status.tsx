// TUFFUI Agent Status for recorded steps, without the live timer. See LICENSE.
import { useState } from "react";
import { buildTiming, formatMs, lengthMs, type Timing, type TraceSpan } from "../timing-model";
import { RunTrace } from "./run-trace";

function Step({ span, steps }: { span: TraceSpan; steps: TraceSpan[] }) {
  const children = steps.filter(s => s.parentId === span.id);
  const content = <>
    <span>{span.name}{span.status === "error" && <b className="failed"> · 异常</b>}</span>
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
  if (!elapsedMs && !steps.some(s => s.status === "error")) {
    return duration == null ? null : <div className="timing-note">榜单记录 {formatMs(duration)}，暂无阶段明细。</div>;
  }
  const scale = Math.max(elapsedMs, 1);
  return <section aria-label="运行阶段与耗时" className="run-timing">
    <div className="timing-heading">
      <div>完整轨迹 <strong>{formatMs(elapsedMs)}</strong>
        {prepareMs != null && <span>环境准备 <strong className="prepare">{formatMs(prepareMs)}</strong></span>}
        {agentMs != null && <span>Agent 执行 <strong>{formatMs(agentMs)}</strong></span>}</div>
      <div className="timing-view" role="group" aria-label="耗时视图">
        <button aria-pressed={!flame} onClick={() => setFlame(false)}>阶段</button>
        <button aria-pressed={flame} onClick={() => setFlame(true)}>火焰图</button>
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
            <i aria-hidden="true" /><span>{g.name}{g.status === "error" && <b className="failed"> · 异常</b>}</span>
            <strong>{formatMs(lengthMs(g))}</strong>
            <span className="share">{Math.round(lengthMs(g) / scale * 100)}%</span>
          </summary>
          <div className="steps">
            <div><span>步骤</span><span>开始</span><span>耗时</span></div>
            <ol>{children.map(s => <Step key={s.id} span={s} steps={steps} />)}</ol>
            {!children.length && "没有更细的步骤"}
          </div>
        </details>;
      })}
    </>}
    {duration != null && elapsedMs !== duration &&
      <div className="timing-note">榜单记录 {formatMs(duration)}，完整轨迹含收尾。</div>}
  </section>;
}
