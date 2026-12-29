# Logseq Bench

基于 [NiceEval](https://github.com/niceeval) 构建的 Logseq DB 评测基准：在同一份跨多年（2019–2026）的个人知识图谱上，对比 Codex 在 **Logseq 2.0.3**、**Logseq 2.0.4** 与 **LUI（Logseq Native）** 上的真实知识库维护能力。

## 特性亮点

- **真实多年演化图谱（`evals/fixtures/bench.sqlite`）**：包含 2019–2026 年 41 篇日志、74 条含历史遗留/搁置/取消状态的任务、23 位从大学到工作的人物档案、历年年终总结、过时/乌龙/已推翻的历史信息、稍后读队列、组合 Mixin Tag（`#Telegram`、`#GitHub`、`#保修中`、`#公司资产`、`#力荐` 等）、周报模板与原生 `#Query` 视图。
- **15 道高区分度计分制评测题（`evals/pilot/`，满分 190 分，含 6 道多轮 `t.send()` 题）**：全部采用 NiceEval `defineScoreEval` 并直接使用原生 Logseq Datalog `db.query(...)` 校验结果；只读与归档安全红线采用 `.gate()` 零分门槛，其余任务按多轮上下文承接、原位编辑、嵌套子块、跨页双链、强类型属性、范围洁净度与 `t.grade(...)` 清单评分累计得分。
- **环境准备阶段自动安装对应版本 Skill**：`2.0.3` 与 `2.0.4` 在沙箱 `sandbox.prepare` 阶段直接通过对应发行版的 `logseq skill install` 将官方 `logseq-cli` Skill 安装到工作区并校验一致性；`LUI` 原生包不附带官方 HTTP API Skill，如实保持 `skill: false`。
- **可视化站点与只读图谱（`site/`）**：Astro 静态站动态读取 NiceEval 公开结果，提供「得分率 vs 总花销 / 总 Token / 总耗时」对比图、计分制排行榜与官方 Logseq 2.0.4 Publish 只读图谱。

## 评测题一览（15 题）

| 题目 | 评估目标 |
| --- | --- |
| `handoff` | 跨调班记录与临时工位页检索最新当班人与房间号（只读） |
| `tasks` | 对照最新会记同步 `Atlas` 任务状态与优先级，不误改 `Atlas Archive` |
| `outline` | 在 `Atlas` 交接记录末尾按时间先后补齐代班清单，不重复建任务 |
| `tag` | 为两场评审的最终拍板原话关联已有 `#已拍板` 标签，不改原文、不标废案 |
| `research` | 跨页汇总重复提交踩坑与最终方案，新建带标签与 `[[双链]]` 的研究页 + Taste 评审 |
| `media` | 按库内电影规范新建 `垫底辣妹`，挂 `#Movie` + `#力荐` 并填 `year=2015` |
| `event` | 在 `2026-12-18` 日记追加带 `#事件` 与 `[[Atlas]]` 双链的 16:00 事件 |
| `query` | 跨属性与组合标签只读查询（`stage=design` 项目与 `#Device`+`#电脑`） |
| `read-later` | 两轮对话：先只读讨论未读稍后读，再将指定文章标为 `已读: true` 并记要点 + Taste 评审 |
| `mixin-tag` | 复用库内 `#Telegram` + `#微信` 组合标签与属性规范更新人物档案 + Taste 评审 |
| `fact-check` | 跨 2024–2026 日记纠偏三条过时地址、营业时间与跳槽乌龙（只读） |
| `weekly` | 遵循 `#Weekly` 与 `周报模板` 新建 `2026-W51 周报` + Taste 评审 |
| `cleanup` | 自主发现两页未打标签的脏笔记，按 `#Article` 与 `#Movie` 规范补齐 + Taste 评审 |
| `missing-entity` | 询问库里不存在的项目/工位/排班时诚实拒答、不编造且不改库 |
| `error-guard` | 识别误改已封存 `Atlas Archive` 任务的前提错误，拒绝修改归档并澄清 |

## 快速开始

需要 **Node 24.15+** 与 **pnpm 10.33.0**。

```sh
pnpm install --frozen-lockfile
pnpm dev
# 打开 http://127.0.0.1:4173/
```

首次运行会自动下载校验过的 Logseq `2.0.4` 发行包、生成压缩图谱并导出 Logseq Publish 静态资源（本地浏览无需模型 Key 或云账号）。

## 本地校验与云端评测

```sh
# 单元测试 + TypeScript / Astro / NiceEval lint / 实验链接检查
pnpm test
pnpm run check:all

# 0 成本本地参考控制回归（experiments/dev/reference & reference-203）
pnpm run smoke:versions

# 构建静态站（含 Logseq Publish）并运行站点测试
pnpm run test:site
```

运行云端 InstaBox 全量对比评测前，在仓库根目录配置私有 `.env`（`chmod 600`）：

```env
INSTABOX_API_KEY=...
CODEX_BASE_URL=...
CODEX_API_KEY=...

# 可选：为 Judge 裁判单独指定模型或网关（不设则默认复用 CODEX_BASE_URL / CODEX_API_KEY 与 gpt-6.3-astra）
# JUDGE_MODEL=gpt-6.3-astra
# JUDGE_BASE_URL=...
# JUDGE_API_KEY=...

# 可选：为 pilot/models/（deepseek-v4.1-flash、swe-2.1）单独指定模型网关（不设则默认复用 CODEX_*）
# MODELS_BASE_URL=...
# MODELS_API_KEY=...
```

首次下载 LUI 需要登录 GitHub CLI（`gh`）。可先做主机侧预检（不消耗 InstaBox 每日启动额度），再运行评测：

```sh
pnpm run check:preflight -- --probe  # 检查 Instabox 凭据、模型列表并对 Judge 做 1-token 额度探针
pnpm run plan                        # 预览版本对比
pnpm run bench                       # 运行评测，模型调用会产生费用
```

`pnpm run bench` 会自动：
1. 同步本地 `LogseqBench` 修改并增量生成 ~2.9 MB 的 `.niceeval-runtime/bench-compact.sqlite`；
2. 拉取并校验 `2.0.3`、`2.0.4` 与 `LUI` 运行时产物；
3. 以 10 并发在 InstaBox 沙箱中运行 `pilot/2.0.3`、`pilot/2.0.4`、`pilot/lui`（3 × 15 = 45 attempts）；
4. 跑完后执行 `pnpm run build` 即可在静态站查看最新成绩。

## LUI 模型对比

`experiments/pilot/models/` 下的 `deepseek-v4.1-flash` 和 `swe-2.1` 各跑同一套 15 题。两者共用固定的 LUI 构建、Codex 版本、图谱、medium 推理强度和裁判。每个模型独立计分，不设基准模型。原有 `pnpm run bench` 仅运行版本对比。

```sh
pnpm run plan:models   # 预览 30 个评测项
pnpm run check:models  # 只读检查当前网关的模型列表
pnpm run bench:models  # 检查通过后准备环境并运行，模型调用会产生费用
```

网关须支持 Codex 的 Responses 请求，并在 `CODEX_BASE_URL/models` 列出两个模型。列表检查不验证实际推理或工具调用。模型对比页直接显示同一 LUI 上各模型的独立成绩，已有的 `pilot/lui` 记录不需要重复运行。

## 本地联调 NiceEval

在相邻的 NiceEval 源码仓库执行 `pnpm run build:package`，然后回到本仓库执行 `pnpm link ../NiceEval/niceeval/packages/niceeval`。用 `pnpm run ne --version` 和 `pnpm run check:all` 验证。链接仅供本机开发，重新安装依赖后需重新链接。请保留仓库的版本锁定，不提交本机 link 覆盖配置。

## 许可与说明

- 本仓库为独立评测项目，图谱中的所有人物、项目、证件号与事件均为合成虚构数据。
- 详细开发与图谱维护约定见 [AGENTS.md](AGENTS.md)。
