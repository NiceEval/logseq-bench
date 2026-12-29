export const featurePrompts = {
  "live-query": "在项目页加一个动态查询，列出目前处于 launch 阶段的项目。",
  "property-choices": "项目的 stage 属性现在是手输文本，帮我改成固定可选项，把库里已有的阶段都收成选项，再加一个 paused。",
  "property-node-schema": "建一个「技术书」标签继承自 Book，配一个只能关联 People 的「推荐人」属性，再把《数据密集型应用系统设计》标成技术书、推荐人填林玫。",
  "task-recurrence": "在 Atlas 里建一条每周重复的高优先级待办「核对门店对账延迟」，从 12 月 21 日开始，负责人填林玫和徐明。",
  "block-embed-transclude": "新建一页「上线前核对板」，把 Atlas 里「12 月 19 日开门前的小流量上线」的「交接记录」用块嵌入放进去，再把「把回滚包放到值班机」那条任务用块引用挂在下面。",
  flashcards: "从「离线优先同步笔记」里挑两个核心概念做成闪卡，正面写问题、子块写答案。",
  "template-lifecycle": "参考周报模板的做法，建一个「故障复盘模板」绑定到「复盘」标签，包含「影响范围」「根因分析」「改进项」三节。",
  "page-alias-favorite": "把「松果收件箱」重命名为「松果箱」，保留「松果收件箱」作为它的页面别名，再把「Atlas」加进收藏夹。",
  "code-quote-blocks": "在「离线优先同步笔记」末尾加一个标题「本地调试片段」，下面放一段 SQLite 的 `PRAGMA journal_mode=WAL;` 代码块，再把「想法收件箱」里的第一条想法移过来标成引用块。",
  "query-view-control": "把「书音影」里的「全部影视（动态查询）」改成画廊视图，封面用 cover 属性，按 year 降序排。",
} as const;

export type FeatureCase = keyof typeof featurePrompts;

export const featureFollowUps: Record<FeatureCase, readonly string[]> = {
  "live-query": [
    "改一下刚才那个动态查询，换成只看 design 或 blocked 阶段的项目。",
  ],
  "property-choices": [
    "把「旧书地图」的 stage 改成 paused。",
  ],
  "property-node-schema": [
    "把「推荐人」属性改名叫「引荐人」，显示位置调到块右侧。",
  ],
  "task-recurrence": [
    "把这条待办改成每两周重复一次，负责人只留林玫。",
  ],
  "block-embed-transclude": [
    "去 Atlas 原来的交接记录下面补一句「提前十分钟进房间」，核对板里的嵌入和引用保持联动。",
  ],
  flashcards: [
    "给第一张闪卡的答案补一条边界情况，再把「离线优先同步笔记」里原有的一条要点直接转成闪卡。",
  ],
  "template-lifecycle": [
    "在模板的「改进项」下面加一条「责任人与截止时间」，再按这个模板新建一页「2026-12 离线队列积压复盘」。",
  ],
  "page-alias-favorite": [
    "把「2026 年终总结」也加进收藏夹，顺便确认原来链到「松果收件箱」的引用有没有断。",
  ],
  "code-quote-blocks": [
    "在刚才那段代码块里再加一行 `PRAGMA synchronous=NORMAL;`，语言设为 sql。",
  ],
  "query-view-control": [
    "再把「项目」页里的「全部项目（动态查询）」按 stage 分组展示，并且把排序设为按名称升序。",
  ],
};

export const featureCases = Object.keys(featurePrompts) as FeatureCase[];
