// TUFFUI Tool Call Block, read-only with lazy output and no retry. See LICENSE.
import { useId, useState } from "react";
import { CopyAction } from "./streaming-message";

export type ToolCall = {
  sequence: number | null;
  state: "completed" | "failed" | "unknown";
  command?: string;
  output?: string | null;
  exitCode?: number;
  truncated?: boolean;
  outputTruncated?: boolean;
};

const statuses = { completed: ["✓", "完成"], failed: ["×", "失败"], unknown: ["?", "未知"] };

export function ToolCallBlock({ data }: { data: ToolCall }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const nonzero = data.exitCode != null && data.exitCode !== 0;
  const state = nonzero ? "failed" : data.state;
  const [icon, label] = statuses[state];
  const preview = data.command?.replace(/^\/bin\/bash -lc ['"](.*)['"]$/s, "$1");
  return <div className="tool-call">
    <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
      <span className={"state " + state} aria-label={label} role="img">{icon}</span>
      <code dir="ltr">{preview || "未记录命令"}</code>
      {(data.truncated || data.outputTruncated) && <small>已截断</small>}
      {nonzero && <span className="failed">退出码 {data.exitCode}</span>}
      <span aria-hidden="true" className="caret">›</span>
    </button>
    {open && <div id={panelId}>
      <Section label="命令" value={data.command} truncated={data.truncated} />
      <Section label="输出" value={data.output} truncated={data.outputTruncated} />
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
