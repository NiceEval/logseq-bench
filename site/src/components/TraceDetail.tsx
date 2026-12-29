import { createRoot } from "react-dom/client";
import { AgentStatus } from "./ui/agent-status";
import { CopyAction, StreamingMessage } from "./ui/streaming-message";
import { ToolCallBlock, type ToolCall } from "./ui/tool-call-block";
import type { Timing } from "./timing-model";

type Message = {
  sequence: number; turn?: number; role: "user" | "assistant"; prompt?: string;
  text?: string; truncated?: boolean; terms?: string[];
};
type Check = {
  state: "passed" | "partial" | "failed" | "unknown"; name: string; reason?: string;
  earned?: number | null; points?: number; gated?: boolean;
};
type Detail = {
  calls: ToolCall[]; messages: Message[]; spans: Timing[]; truncated: boolean; checks: Check[];
};

const checkStates = {
  passed: ["✓", "通过"], partial: ["◐", "部分得分"], failed: ["×", "未通过"], unknown: ["?", "未知"],
} as const;
// 保留一位小数，整数不带小数点
const formatScore = (n: number) => {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

function Conversation({ message: m, multiTurn }: { message: Message; multiTurn: boolean }) {
  if (m.role === "user") return <li className="message user">
    <header className="tool"><b>{multiTurn ? "第 " + (m.turn ?? 1) + " 轮 · 用户" : "用户"}</b>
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
  const multiTurn = messages.filter(m => m.role === "user").length > 1;
  const events = [
    ...messages.map(m => ({ sequence: m.sequence,
      node: <Conversation key={"m" + m.sequence} message={m} multiTurn={multiTurn} /> })),
    ...calls.map((c, i) => ({ sequence: c.sequence ?? Infinity, node: <li key={"c" + i}><ToolCallBlock data={c} /></li> })),
  ].sort((a,b) => a.sequence - b.sequence);
  return <>
    <AgentStatus spans={spans} duration={duration} />
    <h3>执行过程</h3>
    {detail.truncated && <p className="hint">部分执行记录已截断。</p>}
    <ol className="timeline">{events.length ? events.map(e => e.node) : <li>暂无执行记录</li>}</ol>
    <h3>判分依据</h3>
    <ul className="checks">{checks.length ? checks.map((c,i) => <li key={i}>
      <span className={"state " + c.state} role="img" aria-label={checkStates[c.state][1]}>
        {checkStates[c.state][0]}
      </span>
      <div>
        <div className="check-head"><span>{c.name}</span>
          {c.points != null && <span className="check-score">{formatScore(c.earned ?? 0)} / {formatScore(c.points)} 分</span>}
          {c.gated && <span className="gate-badge">红线</span>}
        </div>
        {c.reason && <p className="failed">{c.reason}</p>}
      </div>
    </li>) : <li>暂无检查记录</li>}</ul>
  </>;
}

export function mountDetail(host: HTMLElement, detail: Detail, duration: number | null) {
  const root = createRoot(host);
  root.render(<TraceDetail detail={detail} duration={duration} />);
  return () => root.unmount();
}
