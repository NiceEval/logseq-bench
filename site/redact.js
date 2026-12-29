// Defense in depth after NiceEval's environment redaction. Only apply this to
// approved transcript fields. It cannot make arbitrary diagnostics publishable.
const hidden = "[REDACTED]";
const key = /(?:[\w-]*?(?:api[_-]?key|token|secret|password|passwd|authorization|access[_-]?key|signature|credential|session[_-]?id)|auth|pwd|sig|cookie|set-cookie)/;
const value = /(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s&;,}"'<>]+)/;
const credential = new RegExp(String.raw`(\b${key.source}["']?\s*[:=]\s*|--${key.source}\s+)${value.source}`, "gi");

/** @param {string} text */
export function redactTraceText(text) {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, hidden)
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/"'<>@]+@/gi, "$1" + hidden + "@")
    .replace(/\b(?:Bearer|Basic)\s+[a-z0-9._~+/=-]+/gi, hidden)
    .replace(/(\b(?:set-cookie|cookie):\s*)[^\r\n]+/gi, "$1" + hidden)
    .replace(credential, "$1" + hidden)
    .replace(/\b(?:sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9_]{16,}|github_pat_[a-z0-9_]{16,}|xox[baprs]-[a-z0-9-]{12,}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+)\b/gi, hidden)
    .replace(/(?:\/(?:Users|home)\/|[a-z]:[\\/]+Users[\\/]+)[^\s"'<>]+/gi, hidden);
}
