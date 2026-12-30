import {
  changeFrequency,
  codexCli,
  commonCliTools,
  instaboxSandbox,
  nodeRuntime,
  shell,
  uploadDirectory,
  uploadFile,
  workspaceInstructions,
} from "niceeval/sandbox";
import { graphFlags } from "./graph.ts";
import { installLogseq, installNative, installNativeCli } from "./installation.ts";
import { compactDatabase, nativeBundle, nativeCliFiles, releaseFiles, type Release } from "./runtime.ts";

const blockGitHubEgress = `set -eu
for host in github.com api.github.com raw.githubusercontent.com gist.github.com codeload.github.com; do
  grep -qE "(^|[[:space:]])$host($|[[:space:]])" /etc/hosts || printf '127.0.0.1 %s\\n' "$host" >> /etc/hosts
done`;

const base = instaboxSandbox({
  templateId: "minimal",
  spec: "instabox-small",
  lifetimeMs: 15 * 60_000,
})
  .before(commonCliTools({ extraAptPackages: ["libsecret-1-0"] }))
  .before(nodeRuntime({ version: "26.15.1" }))
  .before(codexCli())
  .before(shell({ id: "block-github-egress", user: "root", changeFrequency: changeFrequency.rare, command: blockGitHubEgress }));

const cliWorkspaceNotes = [
  "# Workspace",
  "",
  `- 笔记里的今天是 \`${graphFlags.asOf}\`。`,
  "- 操作图谱请使用 `logseq` CLI，每条命令带上 `--graph Bench --root-dir /tmp/logseq-bench`。",
  "- 当前版本的 Logseq CLI Skill 已安装在 `.agents/skills/logseq-cli/SKILL.md`，开始操作前请先阅读并遵循其中的命令规范。",
  "- 本环境为封闭评测工作区：禁止访问 GitHub 或外部互联网查询上游源码、文档或知识库外的事实（仅可访问题面明确给出的 `http://127.0.0.1` 本地链接）。",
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
    .before(workspaceInstructions({ id: "workspace-agents-md", content: cliWorkspaceNotes, mode: "replace" }));
  return { sandbox, runtime, skillDir };
}

export function nativeSandbox() {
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
    .before(workspaceInstructions({ id: "workspace-agents-md", content: cliWorkspaceNotes, mode: "replace" }));
  return { sandbox, runtime };
}
