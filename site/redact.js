import { assertPublicTextSafe, redactPublicText } from "niceeval/inspection";

export const REDACTED_PLACEHOLDER = "[REDACTED]";

// Defense in depth on top of NiceEval's built-in credential & home-path redaction.
const extraPatterns = [
  // Also cover bare `auth=`, `pwd=`, `sig=` with unquoted values not matched by default key rules.
  {
    pattern: /(\b(?:auth|pwd|sig)["']?\s*[:=]\s*)[^\s&;,}"'<>]+/gi,
    replacement: `$1${REDACTED_PLACEHOLDER}`,
  },
];

export const traceRedactionOptions = {
  extraPatterns,
  placeholder: REDACTED_PLACEHOLDER,
};

/** @param {string} text */
export function redactTraceText(text) {
  return redactPublicText(text, traceRedactionOptions);
}

/**
 * Fail-closed gate for serialized public exports powered directly by NiceEval's
 * `assertPublicTextSafe` (explicit env secrets + built-in credential patterns + host home paths).
 *
 * @param {string} serialized
 * @param {readonly { key: string; value: string }[]} [secrets]
 * @param {string} [targetLabel]
 */
export function assertPublicSafe(serialized, secrets = [], targetLabel = "public output") {
  assertPublicTextSafe(serialized, {
    secrets,
    placeholder: REDACTED_PLACEHOLDER,
    targetLabel,
  });
}
