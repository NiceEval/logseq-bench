# Logseq Bench 站点交付

生产入口为 https://niceeval.com/logseq-bench 。本地预览保留根路径。
使用 NiceEval-Eval 的部署方式，独立的 Argo CD Application 在 niceeval-site
命名空间运行两个无状态副本，复用现有 TLS 与网络策略。仅转发
/logseq-bench 前缀，探针访问 /logseq-bench/_healthz。

GitHub Actions 在 x64 上执行类型检查、单测、NiceEval 静态检查和
Logseq Publish 导出，使用项目锁定的 Linux x64 keytar。站点测试通过后，
main 的发布任务只将同一份静态产物装入 ARM64 nginx 镜像。PR 没有发布权限。
保留手动构建并推送镜像但不部署的选项。发布过程不运行付费评测。

沿用 it-infra 的应用登记规则。独立 Tailscale OIDC 身份仅允许
NiceEval/logseq-bench 的 main 注册短期 tag:ci 节点。app-deployer
仅接受该仓库的 .github/workflows/release-site.yml 发布自己的镜像，
回写 k3s/logseq-bench/kustomization.yaml 并等待 Argo CD 健康。
回滚按 it-infra 的应用回退流程恢复上一版镜像摘要。

公开轨迹仅允许合成图谱 pilot 的已核验题面、经脱敏和核验的 Agent 回复、
Shell 命令与对应输出，以及成绩、判分项和阶段耗时。导出时只取这些字段，
先由 NiceEval 屏蔽环境中的敏感值，再过滤凭据和宿主机私人路径。
提交前检查本次新增的文本，发现敏感信息时先修正过滤规则并重新导出。
原始 NiceEval 数据库、环境变量、内部推理、诊断、定位符及本地运行日志
不进入仓库和镜像。

## 自动发布

向 main 推送非纯 Markdown 变更时，检查通过后自动部署。手动运行
`gh workflow run release-site.yml --ref main -f deploy=true` 可重新发布，
设为 `deploy=false` 则只构建并推送镜像。缺少发布配置时部署应报错。

Tailscale 中的 `LogseqBenchRelease` 使用 GitHub 发行方，Subject 为
`repo:NiceEval@299011141/logseq-bench@1516107302:ref:refs/heads/main`，
仅授予限定 `tag:ci` 的 Auth Keys 读写权限。仓库改名或转移时需要重新核对
Subject 和发布器登记。公开的 Client ID 与 Audience 分别存放在仓库变量
`APP_RELEASE_TS_CLIENT_ID` 和 `APP_RELEASE_TS_AUDIENCE`，
发布器地址存放在 `APP_RELEASE_DEPLOYER_URL`。

## 更新公开成绩

在本地完成评测后，运行 `node site/export-results.js`，检查
`site/published.json` 只含公开摘要和逐题详情，连同匹配的合成固件一起提交。
发布时从这个快照构建，校验固件 SHA-256，并逐条检查详情文件。
本地运行 `LOGSEQ_BENCH_RELEASE=1 pnpm run test:site` 可复现发布检查。
日常开发继续直接读取本机 NiceEval 结果。

CI 使用 `dev/reference` 和 `dev/reference-203` 检查实验与沙箱的连接。
云端 pilot 导入时会读取未入库的二进制文件，LUI 还依赖有期限的上游制品。
准备好对应版本、压缩图谱和 LUI 后，在评测环境运行 `pnpm run check:all`。
