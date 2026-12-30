// TUFFUI Streaming Message, restricted to published replies. See LICENSE.
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { t } from "../trace-messages";

const formatting = [
  "p", "br", "strong", "em", "del", "ul", "ol", "li", "blockquote", "pre", "code",
  "h1", "h2", "h3", "h4", "h5", "h6", "hr", "table", "thead", "tbody", "tr", "th", "td",
];

export function CopyAction({ content, label }: { content: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return <button type="button" className="copy-trace" aria-label={label} onClick={async event => {
    const source = event.currentTarget.parentElement?.nextElementSibling;
    try {
      await navigator.clipboard.writeText(content);
      setFeedback(t.copied);
    } catch {
      if (source) window.getSelection()?.selectAllChildren(source);
      setFeedback(t.selected);
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setFeedback(""), 1500);
  }}>{feedback || t.copy}</button>;
}

export function StreamingMessage({ content, truncated }: {
  content: string; truncated?: boolean;
}) {
  return <article aria-label={t.reply}>
    <header className="tool">
      <b>Codex{truncated && " · " + t.truncatedMessage}</b>
      {content && <CopyAction content={content} label={t.copyMessage} />}
    </header>
    <div className="reply" dir="auto" translate="no">
      <Markdown remarkPlugins={[remarkGfm]} allowedElements={formatting} unwrapDisallowed>{content}</Markdown>
    </div>
  </article>;
}

// 用户指令：多轮题标注轮次，展示经统一脱敏的真实发送内容
export function UserPrompt({ label, prompt }: { label: string; prompt?: string | null }) {
  return <>
    <header className="tool"><b>{label}</b>
      {prompt && <CopyAction content={prompt} label={t.copyMessage} />}</header>
    {prompt ? <p lang="zh-CN" translate="no">{prompt}</p> : <p>{t.unverified}</p>}
  </>;
}
