import { createRoot } from "react-dom/client";
import { AgentStatus } from "./ui/agent-status";
import { CopyAction, StreamingMessage } from "./ui/streaming-message";
import { ToolCallBlock, type ToolCall } from "./ui/tool-call-block";
import type { Timing } from "./timing-model";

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
    <header className="tool"><b>用户</b>
      {m.prompt && <CopyAction content={m.prompt} label="消息" />}</header>
    <p>{m.prompt ?? "题面未核实"}</p>
  </li>;
  const content = m.text ?? (m.terms?.length ? "提及 " + m.terms.join("、") : "未记录回复");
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
    <h3>执行过程</h3>
    {detail.truncated && <p className="hint">部分执行记录已截断。</p>}
    <ol className="timeline">{events.length ? events.map(e => e.node) : <li>暂无执行记录</li>}</ol>
    <h3>判分依据</h3>
    <ul className="checks">{checks.length ? checks.map((c,i) => <li key={i}>
      <span className={"state " + c.state} role="img"
        aria-label={c.state === "passed" ? "通过" : c.state === "failed" ? "未通过" : "未知"}>
        {c.state === "passed" ? "✓" : c.state === "failed" ? "×" : "?"}
      </span>
      <div>{c.name}{c.reason && <p className="failed">{c.reason}</p>}</div>
    </li>) : <li>暂无检查记录</li>}</ul>
  </>;
}

export function mountDetail(host: HTMLElement, detail: Detail, duration: number | null) {
  const root = createRoot(host);
  root.render(<TraceDetail detail={detail} duration={duration} />);
  return () => root.unmount();
}
