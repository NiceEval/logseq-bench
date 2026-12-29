// TUFFUI Tool Call Block, read-only with lazy output and no retry. See LICENSE.
import { useId, useState } from "react";
import { CopyAction } from "./streaming-message";
import { t } from "../trace-messages";

export type ToolCall = {
  sequence: number | null;
  state: "completed" | "failed" | "unknown";
  command?: string;
  output?: string | null;
  exitCode?: number;
  truncated?: boolean;
  outputTruncated?: boolean;
};

const statuses = { completed: ["✓", t.completed], failed: ["×", t.commandFailed], unknown: ["?", t.unknown] };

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
      <code dir="ltr" translate="no">{preview || t.command.missing}</code>
      {(data.truncated || data.outputTruncated) && <small>{t.truncated}</small>}
      {nonzero && <span className="failed">{t.exitCode} {data.exitCode}</span>}
      <span aria-hidden="true" className="caret">›</span>
    </button>
    {open && <div id={panelId}>
      <Section label={t.command} value={data.command} truncated={data.truncated} />
      <Section label={t.output} value={data.output} truncated={data.outputTruncated} />
    </div>}
  </div>;
}

function Section({ label, value, truncated }: { label: typeof t.command; value?: string | null; truncated?: boolean }) {
  return <section>
    <header className="tool">{label.title}{truncated && " · " + t.truncated}
      {value && <CopyAction content={value} label={label.copy} />}
    </header>
    {value ? <pre dir="ltr" translate="no" tabIndex={0}>{value}</pre> : <p>{value == null ? label.missing : label.empty}</p>}
  </section>;
}
