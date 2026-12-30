import assert from "node:assert/strict";
import test from "node:test";
import { assertPublicSafe, redactTraceText } from "../site/redact.js";

test("remove credentials from shell, JSON, HTTP and URL text", () => {
  for (const line of [
    "export CODEX_API_KEY=private-value",
    "curl --api-key 'private-value with spaces' https://example.com",
    '{"access_token":"private-value","other":123}',
    "Authorization: Bearer private-value",
    "Authorization: Basic cHJpdmF0ZS12YWx1ZQ==",
    "Cookie: a=public; b=private-value",
    "https://guest:private-value@example.org/graph?sig=private-value&lang=zh",
    "sk-private-value1234567890",
    "-----BEGIN RSA PRIVATE KEY-----\nprivate-value\n-----END RSA PRIVATE KEY-----",
  ]) {
    const filtered = redactTraceText(line);
    assert.doesNotMatch(filtered, /private-value|cHJpdmF0ZS12YWx1ZQ|with spaces/);
    assert.match(filtered, /\[REDACTED\]/);
    assert.equal(redactTraceText(filtered), filtered);
  }
});

test("remove developer paths and preserve sandbox commands and synthetic notes", () => {
  assert.doesNotMatch(redactTraceText(String.raw`/Users/privateUser/vault /home/privateUser/x C:\Users\privateUser\file`), /privateUser/);
  const original = "/bin/bash -lc 'logseq search Atlas --graph Bench --root-dir /tmp/logseq-bench | head -100'\n北门 · 林玫 · B07\n[[SQLite Is Not a Toy Database]]\nToken usage 20,000";
  assert.equal(redactTraceText(original), original);
});

test("assertPublicSafe fails closed on unredacted env secrets, tokens or host home paths", () => {
  assert.doesNotThrow(() =>
    assertPublicSafe(
      JSON.stringify({ prompt: "帮我查一下 Atlas", path: "/Users/[user]/vault", key: "[REDACTED]" }),
      [{ key: "API_KEY", value: "super-secret-token-value" }],
      "test.json",
    ),
  );
  assert.throws(
    () => assertPublicSafe("leaked super-secret-token-value here", [{ key: "API_KEY", value: "super-secret-token-value" }], "test.json"),
    /API_KEY/,
  );
  for (const leaked of [
    "sk-liveSecret1234567890",
    "Authorization: Bearer abcdef123456",
    "read /Users/alice/notes.md",
    "read /home/bob/work/app.ts",
    "-----BEGIN PRIVATE KEY-----",
  ]) {
    assert.throws(() => assertPublicSafe(leaked, [], "test.json"), /Refusing to deliver/);
  }
});
