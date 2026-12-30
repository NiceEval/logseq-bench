# Logseq Bench

基于 [NiceEval](https://github.com/niceeval) 构建的 Logseq DB 评测基准：在同一份跨多年（2019–2026）的个人知识图谱上，对比 Codex 在 **Logseq 2.0.4** 与 **LUI（Logseq Native）** 以及不同底层模型上的真实知识库维护能力。

## 特性亮点

- **真实多年演化图谱（`evals/fixtures/bench.sqlite`）**：包含 2019–2026 年多年日志、74 条含历史遗留/搁置/取消状态的任务、23 位从大学到工作的人物档案、历年年终总结、过时/乌龙/已推翻的历史信息、稍后读队列、组合 Mixin Tag（`#Telegram`、`#GitHub`、`#保修中`、`#公司资产`、`#力荐` 等）、ISO-8601 对齐的周报与周报模板，以及原生 `#Query` 视图。
- **33 道公平对照计分制主集（`evals/pilot/`）+ 2 道 CLI 能力探针题（`evals/capabilities/`）**：
  - `evals/pilot/` 全部采用 NiceEval `defineScoreEval` 并直接使用原生 Logseq Datalog `db.query(...)` 校验结果；只读与归档安全红线采用 `.gate()` 零分门槛，轻量化回复核对采用 `turn.judge(...)` / `turn.grade(...)`，开放式 Logseq Taste 评审统一由只读 Agent-as-Judge（`logseqTasteReviewer = defineJudgeAgent(...)`）进入当前沙箱实地查库并逐项内联打分。
  - `evals/capabilities/`（`page-alias-favorite`、`query-view-control`）用于单独追踪上游 LUI CLI 写入白名单限制（`:block/alias`、`:block/link`、`:logseq.property.view/*`、`:logseq.property.table/*`），不污染 `pilot/` 公平对照主集与模型对比。
- **统一 Skill 注入与封闭评测环境**：`2.0.4` 与 `LUI` 均在沙箱 `sandbox.prepare` 阶段通过各自版本的 `logseq skill install` 自动安装官方 `logseq-cli` Skill 并校验一致性（`skill: true`）；沙箱内屏蔽 GitHub 公网域名以防上游源码泄露，网页抓取题（`read-later-intake`）通过沙箱内本地确定性 HTTP Fixture（`evals/fixtures/web/server.mjs`）提供零漂移测试页。
- **可视化站点与只读图谱（`site/`）**：Astro 静态站动态读取 NiceEval 公开结果，支持多 Attempt（默认 `attempts: 3`）均值汇总与透明标注沿用单元格，提供「得分率 vs 总花销 / 总 Token / 总耗时」对比图、计分制排行榜与官方 Logseq 2.0.4 Publish 只读图谱。

## 评测题分组一览

- **主集 `evals/pilot/`（33 题，版本对比与 LUI 模型对比共用）**：
  - 只读检索与事实边界：`handoff`、`query`、`fact-check`、`missing-entity`、`fuzzy-memory-recall`、`journal-coverage-audit`
  - 任务与大纲维护：`tasks`、`outline`、`event`、`error-guard`、`eisenhower-tasks`、`scattered-task-consolidate`、`task-recurrence`
  - 标签、属性与 Schema 演进：`tag`、`mixin-tag`、`device-mixin-lifecycle`、`place-mixin-discovery`、`property-choices`、`property-node-schema`、`template-lifecycle`
  - 知识沉淀、整理与动态查询：`research`、`media`、`read-later`、`read-later-intake`、`weekly`（新建 `2026-W52 周报`）、`cleanup`、`dangling-media-hydrate`、`duplicate-page-merge`、`live-query`、`longform-distill-cards`、`longform-logseq-flavor`、`reading-quote-embed`、`thematic-reading`
- **能力探针 `evals/capabilities/`（2 题）**：`page-alias-favorite`、`query-view-control`
- **本地回归控制 `evals/controls/`（5 题）**：供 `experiments/dev/reference.ts` 0 成本回归验证评测锚点与 `diffGraph` / 快照契约

## 快速开始

需要 **Node 24.15+** 与 **pnpm 10.33.0**。

```sh
pnpm install --frozen-lockfile
pnpm dev
# 打开 http://127.0.0.1:4173/
```

首次运行会自动下载校验过的 Logseq `2.0.4` 发行包、生成压缩图谱并导出 Logseq Publish 静态资源（本地浏览无需模型 Key 或云账号）。若需把本地桌面端 `~/logseq/graphs/LogseqBench` 的改动显式导出回 `evals/fixtures/bench.sqlite`，请运行 `node src/prepare.ts --sync-local` 或 `pnpm run sync:graph`（日常 `dev`/`build`/`bench` 不会静默覆写图谱资产）。

## 本地校验与云端评测

```sh
# 单元测试 + TypeScript / Astro / NiceEval lint / 实验链接检查
pnpm test
pnpm run check:all

# 0 成本本地参考控制回归（experiments/dev/reference.ts）
pnpm run smoke

# 构建静态站（含 Logseq Publish）并运行站点测试
pnpm run test:site
```

运行云端 InstaBox 正式对比评测前，在仓库根目录配置私有 `.env`（`chmod 600`）：

```env
INSTABOX_API_KEY=...
CODEX_BASE_URL=...
CODEX_API_KEY=...

# 强烈建议：为 Judge 裁判指定独立于被测模型的模型（避免自评偏差）
JUDGE_MODEL=...
# JUDGE_BASE_URL=...
# JUDGE_API_KEY=...

# 可选：为 pilot/models/（deepseek-v4.1-flash、swe-2.1）单独指定模型网关（不设则默认复用 CODEX_*）
# MODELS_BASE_URL=...
# MODELS_API_KEY=...
```

首次下载 LUI 需要登录 GitHub CLI（`gh`）。可先做主机侧预检（不消耗 InstaBox 每日启动额度），再运行评测：

```sh
pnpm run check:preflight -- --probe  # 检查 Instabox 凭据、模型列表、独立 Judge 守卫并做 1-token 探针
pnpm run plan                        # 预览版本对比（pilot/2.0.4 与 pilot/lui）
pnpm run bench                       # 运行评测（默认 attempts=3，可用 -- --attempts 1 快速冒烟）
```

`pnpm run bench` 会自动：
1. 校验并拉取 `2.0.4` 与 `LUI` 运行时产物，并增量生成 `.niceeval-runtime/bench-compact.sqlite`；
2. 以默认并发 5（`niceeval.config.ts`）在 InstaBox 沙箱中运行 `pilot/2.0.4` 与 `pilot/lui`（33 题 × 3 attempts）；
3. 单独追踪上游 CLI 能力缺口可运行 `pnpm run ne exp --experiment capabilities/`；
4. 跑完最新完整实验后，执行 `node site/export-results.js` 刷新 `site/published.json`，再执行 `pnpm run build` 发布静态站。

## LUI 模型对比

`experiments/pilot/models/` 下的 `deepseek-v4.1-flash` 和 `swe-2.1` 各跑同一套 33 道 `pilot/` 题（默认 `attempts: 3`）。两者共用固定的 LUI 构建、Codex 版本、图谱、medium 推理强度和独立裁判。

```sh
pnpm run plan:models   # 预览模型对比计划
pnpm run check:models  # 只读检查网关模型列表与独立 Judge 配置
pnpm run bench:models  # 检查通过后准备环境并运行，模型调用会产生费用
```

## 本地联调 NiceEval

在相邻的 NiceEval 源码仓库执行 `pnpm run build:package`，然后回到本仓库执行 `pnpm link ../NiceEval/niceeval/packages/niceeval`。用 `pnpm run ne --version` 和 `pnpm run check:all` 验证。链接仅供本机开发，重新安装依赖后需重新链接。请保留仓库的版本锁定，不提交本机 link 覆盖配置。

## 许可与说明

- 本仓库为独立评测项目，图谱中的所有人物、项目、证件号与事件均为合成虚构数据。
- 详细开发与图谱维护约定见 [AGENTS.md](AGENTS.md)。
