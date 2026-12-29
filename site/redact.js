import { redactPublicText } from "niceeval/inspection";

// Defense in depth after NiceEval's environment redaction. Only apply this to
// approved transcript fields. It cannot make arbitrary diagnostics publishable.
const credentialKey = /(?:[\w-]*?(?:api[_-]?key|token|secret|password|passwd|authorization|access[_-]?key|signature|credential|session[_-]?id)|auth|pwd|sig)/;
const extraPatterns = [
  // Cover quoted values with spaces and short auth/pwd/sig keys on top of SDK defaults.
  {
    pattern: new RegExp(String.raw`(\b${credentialKey.source}["']?\s*[:=]\s*|--${credentialKey.source}\s+)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')`, "gi"),
    replacement: "$1[REDACTED]",
  },
  {
    pattern: /(\b(?:auth|pwd|sig)["']?\s*[:=]\s*)[^\s&;,}"'<>]+/gi,
    replacement: "$1[REDACTED]",
  },
  { pattern: /\[redacted(?:-[a-z0-9_-]+)?\]/g, replacement: "[REDACTED]" },
];

/** @param {string} text */
export function redactTraceText(text) {
  return redactPublicText(text, { extraPatterns });
}
