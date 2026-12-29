# Logseq Bench Agent Guide

本仓库是基于 [NiceEval](https://github.com/niceeval) 的 Logseq DB 评测基准：在同一份多年演化的个人知识图谱（`evals/fixtures/bench.sqlite`）上，评测 Codex 在 Logseq `2.0.3`、`2.0.4` 与 `LUI` 上的跨页检索、任务同步、大纲编辑、组合标签、稍后读讨论、模板复用、脏页整理与错误边界判断能力。

## 仓库结构

- `evals/fixtures/bench.sqlite`：唯一静态评测图谱（2019–2026 多年日志、74 条任务、组合 Mixin Tag、稍后读、周报模板、原生 `#Query` 块、历年错误与过时记录）。
- `evals/pilot/*.eval.ts`：15 道正式计分制评测题（`defineScoreEval`，满分 190 分，其中 6 道为多轮 `t.send()` 评测），由版本对比和 LUI 模型对比共同执行。
- `evals/controls/*.eval.ts`：5 道 0 成本本地假 Agent 回归控制题（`defineEval`），供 `experiments/dev/{reference,reference-203}.ts` 校验评测锚点与评分逻辑。
- `experiments/pilot/`：云端 InstaBox 正式对比实验（`2.0.3`、`2.0.4` 在沙箱环境准备阶段通过 `logseq skill install` 自动安装各自对应版本的官方 `logseq-cli` Skill；`lui` 原生包无官方内置 Skill，保持 `skill: false`）。
- `experiments/pilot/models/`：同一 LUI 上的独立模型对比。文件名与模型 ID 一致，新增模型时同步 `src/lui-models.ts` 并检查 `pnpm run plan:models`。
- `experiments/dev/`：本地参考控制实验（`reference`、`reference-203`）。
- `src/logseq-db.ts`：极薄的图谱评测入口 `withLogseq(t, async db => ...)`，只暴露 `db.query(datalog)` 与 `db.changes(scope)`，不封装业务 helper。
- `src/prepare.ts`：自动从本地 `~/logseq/graphs/LogseqBench` 同步修改到 `evals/fixtures/bench.sqlite`，并按 SHA-256 增量通过 EDN 往返压缩为 `.niceeval-runtime/bench-compact.sqlite`（~2.9 MB）供云端沙箱快速上传，同时负责 Logseq Publish 静态导出。
- `site/`：Astro 静态站点，动态读取 NiceEval 公开结果渲染 CursorBench 风格的「得分率 vs 总花销/总 Token/总耗时」图、计分制排行榜与官方 Logseq Publish 只读图谱。

## 编写与修改 Eval 规范

1. **一题一文件，直接写原生 Datalog**：所有 `evals/pilot/*.eval.ts` 统一使用 `defineScoreEval` 与 `db.query(...)` 直接查 Logseq DB，不再新增 `db.task`/`db.page`/`db.block` 等自定义包装 helper。
2. **自然短提示词**：`t.send(...)` 只写贴近真实用户的简短中文指令，不给提示词塞正则迎合词，也不剧透答案线索。
3. **断言与计分规范**：
   - 所有 `.label(...)` 使用中文，不使用 `·` 间隔号，不使用 `?.` 可选链。
   - 正则断言使用 `pattern(/.../)`（不要用 `matches(...)`，`matches` 仅用于 Standard Schema）。
   - `defineScoreEval` 中每条断言必须显式标注 `.score(n)`、`.gate()`、`.require()` 或 `.recordOnly()`，不得残留无消费检查；不靠提前 `return` 跳过后续 `.score(n)`，保持单题满分分母恒定。
   - 安全红线（如只读题不得改库、归档保护与禁止编造）使用 `.gate()` / `.gate(1)` 触发零分门槛；分项完成度使用 `.score(n)`；多维开放质量与 Logseq Taste 使用 `t.grade(material, criteria).score(n)` 清单评分。
   - 写操作题必须校验 `db.changes(...)` 严格限定在允许修改的页面/范围内；只读题必须用 `t.check(await db.changes(), equals([])).gate()` 兜底。
   - 在每段 Datalog 查询与断言块上方保留简明中文 `//` 注释，说明在查什么、评估什么。

## 图谱维护规范（`LogseqBench` → `bench.sqlite`）

- 本地桌面端 Logseq 打开 `LogseqBench`（`~/logseq/graphs/LogseqBench/db.sqlite` 软链到 `evals/fixtures/bench.sqlite`），任何 `prepare.ts` / `dev` / `build` / `bench` 命令都会自动同步并增量生成 `.niceeval-runtime/bench-compact.sqlite`。
- 遵循 Logseq DB 组合 Tag 与强类型属性设计：
  - `#People` + 关系标签（`#同事`/`#前同事`/`#同学`/`#朋友`/`#公众人物`）+ 账号/身份 Mixin（`#Telegram`/`#Twitter`/`#GitHub`/`#微信`/`#中国居民`）。
  - `#Device` + 分类标签（`#电脑`/`#音频`/`#阅读器`/`#手机`/`#平板`/`#外设`/`#存储`/`#相机`）+ 生命周期/资产 Mixin（`#归档`/`#保修中`/`#公司资产`/`#已出二手`）。
  - `#Article`/`#Video`/`#Podcast` 统一用 `url`（`url` 类型）+ `已读`（`checkbox` 布尔类型）驱动稍后读队列。
  - `#Weekly` 配合 `周报模板`（`#Template`）与 `date` 类型属性 `开始日期` / `结束日期`，日记引用用单行 `[[Dec 14th, 2026]]`，块引用用 `[[uuid]]`。
  - 总览页（`书音影`/`稍后读`/`我的设备`/`项目`/`人物与地点`/`研究与会议`/`决策`）使用 Logseq DB 原生 `#Query` 块（如 `#Book`、`(or #Movie #TV)`、`#已拍板`），不手写静态列表，不使用已弃用的 `{{query}}`，不在正文中使用中文书名号 `《》`。
- **严禁破坏评测锚点**：`Atlas` / `Atlas Archive` 原始任务、`Atlas 上线碰头` 与 `松果移动端评审` 的两条未打标拍板原话、`十二月调班` 与 `十二月临时工位，走北门` 的当班/工位线索、`stage: "design"` 项目集合（`松果收件箱`、`旧书地图`）、`#Device` + `#电脑` 集合（`MacBook Pro M4`、`值班机 ThinkPad`）、`Dec 18th, 2026` 无 `16:00` 块、`临时摘录：SQLite 性能调优` 与 `千与千寻` 两页未整理脏笔记。

## 常用命令与门禁

```sh
pnpm test                  # 单元测试（tests/*.test.ts）
pnpm run check:all         # tsc + astro check + niceeval lint + niceeval exp --dry=check
pnpm run smoke:versions    # 0 成本本地参考控制回归（dev/reference & dev/reference-203）
pnpm run test:site         # 构建 Logseq Publish + Astro 静态站并运行站点校验
pnpm run dev               # 本地预览排行榜与只读 Logseq Publish（http://127.0.0.1:4173）
pnpm run plan:models       # 预览 LUI 模型对比，不调用模型
pnpm run bench:models      # 先查网关模型，再跑 LUI 模型对比
pnpm run bench             # 云端 InstaBox 版本对比（pilot/2.0.3、pilot/2.0.4、pilot/lui）
```

## 隐私与安全边界

- 禁止将 `.env`、API Key、真实个人隐私数据或本地 `.niceeval-local/` 运行日志提交进仓库。
- 所有图谱人物、身份证号、项目和事件均为虚构合成数据。
