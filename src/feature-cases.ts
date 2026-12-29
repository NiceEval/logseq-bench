export const featurePrompts = {
  "eisenhower-tasks": "任务太多了，帮我按四象限把没做完的待办分一下类，再建个待办总览页方便每天看。",
  "longform-logseq-flavor": "我从网页粘了篇离线优先与本地数据工程实践的长文进来，帮我整理润色一下格式。",
  "longform-distill-cards": "刚粘进来那篇复杂系统事故人因与防错的外文剪藏有点乱，帮我整理一下格式，提炼出重点。",
  "thematic-reading": "我想做个计算机系统方向的主题阅读，先看看库里已经有哪些相关的书，再挑 5 本经典补进书单，选两本标成在读。",
  "read-later-intake": "帮我把这几条收进稍后读\nhttps://martinfowler.com/articles/patterns-of-distributed-systems/\nhttps://www.youtube.com/watch?v=NMq0vncHJvU\nhttps://jepsen.io/consistency\nhttps://www.xiaoyuzhoufm.com/episode/61c6cccac525309a443b5b36",
  "device-mixin-lifecycle": "iPad mini 6 1800 卖掉了，新买了台 2026 款苹果 Mac mini，保修到 2027-12，帮我更新一下设备记录。",
  "place-mixin-discovery": "城东新去了一家青石咖啡，有 WiFi 和插座，挺适合带电脑办公，帮我记一下，再看看库里还有哪些适合办公的地方。",
  "reading-quote-embed": "下周要做一次防错和幂等的分享，帮我建一页分享素材，把数据密集型应用系统设计和设计心理学里相关的段落直接引用过来，后面原书笔记改了这边能同步更新。",
  "live-query": "在项目页加个动态列表，只看正在上线的项目。",
  "query-view-control": "把书音影里的影视列表改成带封面的画廊视图，按年份从新到旧排。",
  "property-choices": "项目的阶段改成固定选项，保留现有的几个，再加一个 paused。",
  "property-node-schema": "我想把技术类的书单独建个技术书分类，另外给书加上推荐人用来关联是谁推给我的。数据密集型应用系统设计是林玫推的，先帮我整理上。",
  "task-recurrence": "帮我在 Atlas 里建个高优待办核对门店对账延迟，下周一开始每周重复，负责人填林玫和徐明。",
  "template-lifecycle": "帮我建个故障复盘模板，包含影响范围、根因和改进项，关联到复盘标签上。",
  "page-alias-favorite": "把松果收件箱改名成松果箱，保留原来的名字方便搜索，再加进收藏夹。",
  "duplicate-page-merge": "日记里好几个双链写歪多出空页 帮我全找出来改回真正有内容那页 空页清掉",
  "dangling-media-hydrate": "日记里提过编辑部的故事和坂本龙一那张专辑 都没归进书音影 帮我按库里习惯补好标签和属性",
  "fuzzy-memory-recall": "我记得存过一篇文章说好的模块化不是为了复用 而是方便以后删掉重写 叫啥来着",
  "journal-coverage-audit": "帮我数一下库里每年各有几篇日记 哪一年一篇都没写",
  "scattered-task-consolidate": "港湾剪藏散在日记和项目页里还有几条没干完的待办 先帮我全找出来看看哪些值得留",
} as const;

export type FeatureCase = keyof typeof featurePrompts;

export const featureFollowUps: Record<FeatureCase, readonly string[]> = {
  "eisenhower-tasks": [
    "把这个待办页也挂到右边目录的总览里。",
  ],
  "longform-logseq-flavor": [
    "把里面和库里其他笔记相关的地方也关联起来。",
  ],
  "longform-distill-cards": [
    "这篇看完了，标已读，再把最关键的三条原则做成复习卡片。",
  ],
  "thematic-reading": [
    "结合库里新旧这几本书写一篇计算机系统主题阅读笔记，再对照一下我们之前项目里踩过的坑。",
  ],
  "read-later-intake": [
    "Jepsen 那篇看完了，标已读，再把这几条和库里相关笔记关联一下。",
  ],
  "device-mixin-lifecycle": [
    "之前有条出掉 iPad mini 6 的待办，帮我标成已完成。",
  ],
  "place-mixin-discovery": [
    "青石咖啡以后会常去，帮我标一下。",
  ],
  "reading-quote-embed": [
    "之前日记里记过林玫聊幂等时说过的一句话，帮我找出来摘进分享素材。",
  ],
  "live-query": [
    "改成看设计中和阻塞中的项目。",
  ],
  "query-view-control": [
    "项目页的全部项目列表按阶段分组，组内按名称排序。",
  ],
  "property-choices": [
    "旧书地图先暂停，阶段改成 paused。",
  ],
  "property-node-schema": [
    "推荐人改叫推荐者，展示在右边就行，别单独占下面一块。",
  ],
  "task-recurrence": [
    "改成两周重复一次，负责人只留林玫。",
  ],
  "template-lifecycle": [
    "改进项下面补上责任人和截止时间，再照着这个模板新建一篇 2026-12 离线队列积压复盘。",
  ],
  "page-alias-favorite": [
    "把 Atlas 也加进收藏夹，再帮我确认一下以前引用松果收件箱的地方没断。",
  ],
  "duplicate-page-merge": [
    "帮我复查一遍 看看有没有漏掉或者处理错的",
  ],
  "dangling-media-hydrate": [
    "编辑部的故事挺值得重刷的 标个力荐",
  ],
  "fuzzy-memory-recall": [
    "还有一篇讲别让通知把人搞焦虑 非紧急消息折成定时汇总的 是哪篇 之前打算用到哪个项目",
  ],
  "journal-coverage-audit": [
    "断档那年有留年终总结吗 那年主要干啥了",
  ],
  "scattered-task-consolidate": [
    "那把要留的留在港湾剪藏页 不做的新功能直接取消掉",
  ],
};

export const featureCases = Object.keys(featurePrompts) as FeatureCase[];
