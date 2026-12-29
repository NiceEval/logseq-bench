import { changeFrequency, instaboxSandbox, shell, uploadDirectory, uploadFile, writeText } from "niceeval/sandbox";
import { graphFlags } from "./graph.ts";
import { installLogseq, installNative, installNativeCli, installTools } from "./installation.ts";
import { compactDatabase, lui, nativeBundle, nativeCliFiles, releaseFiles, type Release } from "./runtime.ts";

const base = instaboxSandbox({
  templateId: "minimal",
  spec: "instabox-small",
  lifetimeMs: 15 * 60_000,
})
  .before(shell({
    id: "install-node-and-codex",
    user: "root",
    changeFrequency: changeFrequency.rare,
    command: installTools,
  }));

const cliWorkspaceNotes = [
  "# Workspace",
  "",
  `- 笔记里的今天是 \`${graphFlags.asOf}\`。`,
  "- 操作图谱请使用 `logseq` CLI，每条命令带上 `--graph Bench --root-dir /tmp/logseq-bench`。",
  "- 当前版本的 Logseq CLI Skill 已安装在 `.agents/skills/logseq-cli/SKILL.md`，开始操作前请先阅读并遵循其中的命令规范。",
  "",
].join("\n");

const nativeWorkspaceNotes = [
  "# Workspace",
  "",
  `- 笔记里的今天是 \`${graphFlags.asOf}\`。`,
  "- Logseq Native 已打开 `Bench` 图谱，内置 `logseq.cli.*` HTTP API 配置文件位于 `/tmp/logseq-bench/api.curl`。",
  `- 调用示例：\`curl -sS -K /tmp/logseq-bench/api.curl -d '{"method":"logseq.cli.listPages","args":[{}]}'\``,
  "- 可用方法包括 `getPageData`、`getPageBlocksTree`、`datascriptQuery`、`insertBlockTree`、`addBlockTag`、`upsertBlockProperty` 等。",
  "",
].join("\n");

export function desktopSandbox(release: Release) {
  const { cli, worker, linuxKeytar, skillFile, skillDir, runtime } = releaseFiles(release);
  const sandbox = base
    .before(uploadFile({ id: "logseq-cli", source: cli, to: "/tmp/logseq-cli.js", changeFrequency: changeFrequency.rare }))
    .before(uploadFile({ id: "logseq-skill", source: skillFile, to: "/tmp/logseq-skill.md", changeFrequency: changeFrequency.rare }))
    .before(uploadFile({ id: "logseq-worker", source: worker, to: "/tmp/db-worker-node.js", changeFrequency: changeFrequency.rare }))
    .before(uploadDirectory({ id: "logseq-keytar", source: linuxKeytar, to: "/tmp/logseq-keytar", changeFrequency: changeFrequency.rare }))
    .before(shell({ id: "install-logseq", user: "root", changeFrequency: changeFrequency.rare, command: installLogseq(release) }))
    .before(shell({
      id: "install-logseq-skill",
      changeFrequency: changeFrequency.rare,
      command: "set -eu\nlogseq skill install\ncmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md",
    }))
    .before(uploadFile({ id: "shared-graph", source: compactDatabase, to: "/data/home/personal.sqlite" }))
    .before(writeText({ id: "workspace-agents-md", path: "AGENTS.md", text: cliWorkspaceNotes }));
  return { sandbox, runtime, skillDir };
}

export function nativeSandbox() {
  const sandbox = base
    .before(uploadFile({ id: "lui-linux", source: nativeBundle, to: "/tmp/lui.tar.gz", changeFrequency: changeFrequency.rare }))
    .before(shell({ id: "install-native", user: "root", changeFrequency: changeFrequency.rare, command: installNative }))
    .before(uploadFile({ id: "shared-graph", source: compactDatabase, to: "/data/home/personal.sqlite" }))
    .before(writeText({ id: "workspace-agents-md", path: "AGENTS.md", text: nativeWorkspaceNotes }));
  return { sandbox, runtime: lui };
}

export function nativeCliSandbox() {
  const { cli, skillFile, linuxKeytar, runtime } = nativeCliFiles();
  const sandbox = base
    .before(uploadFile({ id: "lui-linux", source: nativeBundle, to: "/tmp/lui.tar.gz", changeFrequency: changeFrequency.rare }))
    .before(shell({ id: "install-native", user: "root", changeFrequency: changeFrequency.rare, command: installNative }))
    .before(uploadFile({ id: "lui-cli", source: cli, to: "/tmp/logseq-cli.js", changeFrequency: changeFrequency.rare }))
    .before(uploadFile({ id: "lui-skill", source: skillFile, to: "/tmp/logseq-skill.md", changeFrequency: changeFrequency.rare }))
    .before(uploadDirectory({ id: "logseq-keytar", source: linuxKeytar, to: "/tmp/logseq-keytar", changeFrequency: changeFrequency.rare }))
    .before(shell({ id: "install-native-cli", user: "root", changeFrequency: changeFrequency.rare, command: installNativeCli }))
    .before(shell({
      id: "install-logseq-skill",
      changeFrequency: changeFrequency.rare,
      command: "set -eu\nlogseq skill install\ncmp /opt/logseq/.agents/skills/logseq-cli/SKILL.md .agents/skills/logseq-cli/SKILL.md",
    }))
    .before(uploadFile({ id: "shared-graph", source: compactDatabase, to: "/data/home/personal.sqlite" }))
    .before(writeText({ id: "workspace-agents-md", path: "AGENTS.md", text: cliWorkspaceNotes }));
  return { sandbox, runtime };
}
