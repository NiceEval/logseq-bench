import { createRoot } from "react-dom/client";
import { AgentStatus } from "./ui/agent-status";
import { CopyAction, StreamingMessage } from "./ui/streaming-message";
import { ToolCallBlock } from "./ui/tool-call-block";
import type { Timing } from "./timing-model";

type Message = {
  sequence: number; role: "user" | "assistant"; turn: number; prompt?: string;
  text?: string; truncated?: boolean; terms?: string[];
};
type Call = {
  sequence: number | null; command?: string; output?: string | null; state: string;
  actions: string[]; inputTerms: string[]; outputTerms: string[]; exitCode?: number;
  truncated: boolean; outputTruncated: boolean;
};
type Detail = {
  calls: Call[]; messages: Message[]; spans: Timing[]; truncated: boolean;
  checks: { state: string; name: string; reason?: string }[];
};

function Conversation({ message: m, model }: { message: Message; model: string }) {
  if (m.role === "user") return <li className="message user">
    <header className="tool"><b>第 {m.turn} 轮 · 用户</b>
      {m.prompt && <CopyAction content={m.prompt} label="消息" />}</header>
    <p>{m.prompt ?? "题面未核实"}</p>
  </li>;
  const content = m.text ?? (m.terms?.length ? "提及 " + m.terms.join("、") : "未记录回复");
  return <li className="message assistant">
    <StreamingMessage content={content} model={model} truncated={m.truncated} />
  </li>;
}

function CallBlock({ call }: { call: Call }) {
  const name = call.actions.join(" · ");
  const shell = "command" in call || "output" in call;
  return <li>
    <ToolCallBlock data={{
      name: name === "其他工具调用" && shell ? "Shell" : name,
      status: call.state === "completed" ? "success" : call.state === "failed" ? "error" : "unknown",
      args: shell ? call.command : call.inputTerms?.join("、"),
      result: shell ? call.output : call.outputTerms?.join("、"),
      exitCode: call.exitCode, truncated: call.truncated, outputTruncated: call.outputTruncated,
    }} />
  </li>;
}

function TraceDetail({ detail, model, duration }: { detail: Detail; model: string; duration: number | null }) {
  const { checks, calls, messages, spans } = detail;
  const events = [
    ...messages.map(m => ({ sequence: m.sequence, node: <Conversation key={"m" + m.sequence} message={m} model={model} /> })),
    ...calls.map((c, i) => ({ sequence: c.sequence ?? Infinity, node: <CallBlock key={"c" + i} call={c} /> })),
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

export function mountDetail(host: HTMLElement, detail: Detail, model: string, duration: number | null) {
  const root = createRoot(host);
  root.render(<TraceDetail detail={detail} model={model} duration={duration} />);
  return () => root.unmount();
}
