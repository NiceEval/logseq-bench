// TUFFUI Tool Call Block, read-only with lazy output and no retry. See LICENSE.
import { useId, useState } from "react";
import { CopyAction } from "./streaming-message";

export type ToolCall = {
  name: string;
  status: "success" | "error" | "unknown";
  args?: string;
  result?: string | null;
  exitCode?: number;
  truncated?: boolean;
  outputTruncated?: boolean;
};

const statuses = { success: ["✓", "完成"], error: ["×", "失败"], unknown: ["?", "未知"] };

export function ToolCallBlock({ data }: { data: ToolCall }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [icon, label] = statuses[data.status];
  return <div className="tool-call">
    <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
      <span className={"state " + (data.status === "success" ? "completed" : data.status)} aria-label={label} role="img">{icon}</span>
      <strong>{data.name}</strong>
      {(data.truncated || data.outputTruncated) && <small>已截断</small>}
      {data.exitCode != null && <span className={data.exitCode ? "failed" : ""}>退出码 {data.exitCode}</span>}
      <span aria-hidden="true" className="caret">›</span>
    </button>
    {open && <div id={panelId}>
      <Section label="命令" value={data.args} truncated={data.truncated} />
      <Section label="输出" value={data.result} truncated={data.outputTruncated} />
    </div>}
  </div>;
}

function Section({ label, value, truncated }: { label: string; value?: string | null; truncated?: boolean }) {
  return <section>
    <header className="tool">{label}{truncated && " · 已截断"}
      {value && <CopyAction content={value} label={label} />}
    </header>
    {value ? <pre dir="ltr" tabIndex={0}>{value}</pre> : <p>{value == null ? "未记录" + label : "无" + label}</p>}
  </section>;
}
