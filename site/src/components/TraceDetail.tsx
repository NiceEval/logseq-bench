import { createRoot } from "react-dom/client";
import { AgentStatus } from "./ui/agent-status";
import { CopyAction, StreamingMessage } from "./ui/streaming-message";
import { ToolCallBlock, type ToolCall } from "./ui/tool-call-block";
import type { Timing } from "./timing-model";
import { t } from "./trace-messages";

type Message = {
  sequence: number; role: "user" | "assistant"; prompt?: string;
  text?: string; truncated?: boolean; terms?: string[];
};
type Detail = {
  calls: ToolCall[]; messages: Message[]; spans: Timing[]; truncated: boolean;
  checks: { state: string; name: string; reason?: string }[];
};

function Conversation({ message: m }: { message: Message }) {
  if (m.role === "user") return <li className="message user">
    <header className="tool"><b>{t.user}</b>
      {m.prompt && <CopyAction content={m.prompt} label={t.copyMessage} />}</header>
    {m.prompt ? <p lang="zh-CN" translate="no">{m.prompt}</p> : <p>{t.unverified}</p>}
  </li>;
  const content = m.text ?? (m.terms?.length ? t.mentions(m.terms) : t.missingReply);
  return <li className="message assistant">
    <StreamingMessage content={content} truncated={m.truncated} />
  </li>;
}

function TraceDetail({ detail, duration }: { detail: Detail; duration: number | null }) {
  const { checks, calls, messages, spans } = detail;
  const events = [
    ...messages.map(m => ({ sequence: m.sequence, node: <Conversation key={"m" + m.sequence} message={m} /> })),
    ...calls.map((c, i) => ({ sequence: c.sequence ?? Infinity, node: <li key={"c" + i}><ToolCallBlock data={c} /></li> })),
  ].sort((a,b) => a.sequence - b.sequence);
  return <>
    <AgentStatus spans={spans} duration={duration} />
    <h3>{t.timeline}</h3>
    {detail.truncated && <p className="hint">{t.truncatedTrace}</p>}
    <ol className="timeline">{events.length ? events.map(e => e.node) : <li>{t.noEvents}</li>}</ol>
    <h3>{t.checks}</h3>
    <ul className="checks">{checks.length ? checks.map((c,i) => <li key={i}>
      <span className={"state " + c.state} role="img"
        aria-label={c.state === "passed" ? t.passed : c.state === "failed" ? t.failed : t.unknown}>
        {c.state === "passed" ? "✓" : c.state === "failed" ? "×" : "?"}
      </span>
      <div lang="zh-CN" translate="no">{c.name}{c.reason && <p className="failed">{c.reason}</p>}</div>
    </li>) : <li>{t.noChecks}</li>}</ul>
  </>;
}

export function mountDetail(host: HTMLElement, detail: Detail, duration: number | null) {
  const root = createRoot(host);
  root.render(<TraceDetail detail={detail} duration={duration} />);
  return () => root.unmount();
}
