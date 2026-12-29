// TUFFUI Streaming Message, restricted to published plain-text replies. See LICENSE.
import { useEffect, useRef, useState } from "react";

export function CopyAction({ content, label }: { content: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return <button type="button" className="copy-trace" aria-label={"复制" + label} onClick={async event => {
    const source = event.currentTarget.parentElement?.nextElementSibling;
    try {
      await navigator.clipboard.writeText(content);
      setFeedback("已复制");
    } catch {
      if (source) window.getSelection()?.selectAllChildren(source);
      setFeedback("已选中");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFeedback(""), 1500);
  }}>{feedback || "复制"}</button>;
}

export function StreamingMessage({ content, model, truncated }: {
  content: string; model: string; truncated?: boolean;
}) {
  return <article aria-label={model + " 回复"}>
    <header className="tool">
      <b>Codex · {model}{truncated && " · 消息已截断"}</b>
      {content && <CopyAction content={content} label="消息" />}
    </header>
    <p dir="auto">{content}</p>
  </article>;
}
