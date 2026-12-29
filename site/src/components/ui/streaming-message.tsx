// TUFFUI Streaming Message, restricted to published replies. See LICENSE.
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

const formatting = [
  "p", "br", "strong", "em", "del", "ul", "ol", "li", "blockquote", "pre", "code",
  "h1", "h2", "h3", "h4", "h5", "h6", "hr", "table", "thead", "tbody", "tr", "th", "td",
];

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

export function StreamingMessage({ content, truncated }: {
  content: string; truncated?: boolean;
}) {
  return <article aria-label="Codex 回复">
    <header className="tool">
      <b>Codex{truncated && " · 消息已截断"}</b>
      {content && <CopyAction content={content} label="消息" />}
    </header>
    <div className="reply" dir="auto">
      <Markdown remarkPlugins={[remarkGfm]} allowedElements={formatting} unwrapDisallowed>{content}</Markdown>
    </div>
  </article>;
}

// 用户题面：多轮题标注轮次，只展示与题库一致的已核实文本
export function UserPrompt({ label, prompt }: { label: string; prompt?: string }) {
  return <>
    <header className="tool"><b>{label}</b>
      {prompt && <CopyAction content={prompt} label="消息" />}</header>
    <p>{prompt ?? "题面未核实"}</p>
  </>;
}
