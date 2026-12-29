export const featurePrompts = {
  "eisenhower-tasks": "任务太多看着乱，帮我给任务管理加上四象限，把现在还没干完的活跃待办归一下类，再建个待办总览入口页方便每天看。",
  "longform-logseq-flavor": "我从外面粘了篇「长文：离线优先与本地数据的工程实践（剪藏原稿）」进来，看着太乱也没啥 Logseq 味，帮我整理润色一下格式。",
  "longform-distill-cards": "「外文剪藏：复杂系统事故中的人因与防错」那篇原稿粘得太散了，帮我按库里的习惯规整一下格式，提炼出重点。",
  "thematic-reading": "最近想系统补一轮计算机基础和架构书，先翻翻库里已经有哪些，再按现在的记法挑 5 本有意思的经典补进来，选两本标成在读。",
  "read-later-intake": "攒了几条链接帮我收进稍后读：\nhttps://martinfowler.com/articles/patterns-of-distributed-systems/\nhttps://www.youtube.com/watch?v=9xJ2fV0H2yE （Martin Kleppmann 讲 CRDT 和本地优先软件）\nhttps://jepsen.io/consistency\nhttps://www.xiaoyuzhoufm.com/episode/67a1b2c3d4 （聊个人知识管理和双链笔记的播客）",
  "device-mixin-lifecycle": "闲置的 iPad mini 6 挂闲鱼 1800 出掉了；另外新买了台 2026 款苹果 Mac mini 放家里当备份机，保修到 2027-12，帮我更新下设备记录。",
  "place-mixin-discovery": "城东新发现一家「青石咖啡」挺适合带电脑写东西，有 WiFi 和靠窗插座，帮我记到地点里；顺便看看库里还有哪些适合去写年终总结的地方。",
  "reading-quote-embed": "下周组内要做次防错和幂等分享，帮我建一页「分享素材」，把《数据密集型应用系统设计》和《设计心理学》里相关的原文直接引过来，别抄死文本，原书改了这边也能跟着变。",
  "live-query": "项目页帮我加个自动更新的列表，只看正在推进上线的项目。",
  "query-view-control": "书音影里看影视列表太素了，帮我换成带封面的卡片墙，按年份从新到旧排。",
  "property-choices": "项目阶段老是手打容易写歪，帮我改成固定选项，现有的几个留着，再加个 paused。",
  "property-node-schema": "技术书越来越多，帮我在 Book 下面单独分个「技术书」标签，多加个「推荐人」记是谁推给我的，顺手把《数据密集型应用系统设计》归进去，是林玫推的。",
  "task-recurrence": "下周一开始每周都得盯着核对 Atlas 的门店对账延迟，高优，林玫和徐明一起负责。",
  "template-lifecycle": "以后写故障复盘基本都要记影响范围、根因和改进项，帮我配个模板，打上故障复盘标签就能自动带出来。",
  "page-alias-favorite": "「松果收件箱」名字太长，改成「松果箱」吧，不过搜老名字也要能找到，顺便把它钉进收藏夹。",
  "duplicate-page-merge": "日记里好几个双链写歪多出空页 比如灯塔降噪和河狸书店调研 帮我把引用改回有内容那页 空页清掉",
  "dangling-media-hydrate": "日记里提过编辑部的故事和坂本龙一那张专辑 都没归进书音影 帮我按库里习惯补好标签和属性",
  "fuzzy-memory-recall": "我记得存过一篇文章说好的模块化不是为了复用 而是方便以后删掉重写 叫啥来着",
  "journal-coverage-audit": "帮我数一下库里每年各有几篇日记 哪一年一篇都没写",
  "scattered-task-consolidate": "港湾剪藏散在日记和项目页里还有几条没干完的待办 先帮我全找出来看看哪些值得留",
} as const;

export type FeatureCase = keyof typeof featurePrompts;

export const featureFollowUps: Record<FeatureCase, readonly string[]> = {
  "eisenhower-tasks": [
    "顺便把这个待办入口挂进右边目录的总览里，以后好点。",
  ],
  "longform-logseq-flavor": [
    "把里面能跟库里已有笔记挂上钩的地方也都串起来。",
  ],
  "longform-distill-cards": [
    "这篇看完了，标下已读，顺手把最关键的三条原则做成复习卡片。",
  ],
  "thematic-reading": [
    "把新旧书里有共鸣的几本串起来，写一篇「计算机系统主题阅读笔记」，顺带对照下我们之前项目里踩过的坑。",
  ],
  "read-later-intake": [
    "Jepsen 那篇看完了，帮我标下已读，顺便把这几条和库里相关笔记连起来。",
  ],
  "device-mixin-lifecycle": [
    "之前记过一条要出掉 iPad mini 6 的待办，顺手勾掉吧。",
  ],
  "place-mixin-discovery": [
    "青石咖啡这周去了好几次，以后肯定常去，顺手标一下。",
  ],
  "reading-quote-embed": [
    "对了，之前跟林玫聊幂等的时候她说过一句大实话，帮我从日记里找出来摘进素材页。",
  ],
  "live-query": [
    "先不看上线中的了，换成看设计中和卡住的。",
  ],
  "query-view-control": [
    "项目总览那个列表按阶段分个组吧，按名字排就行。",
  ],
  "property-choices": [
    "旧书地图先搁一阵，阶段切到 paused 吧。",
  ],
  "property-node-schema": [
    "推荐人改叫「推荐者」吧，平时不用展开看，放行尾显示就行，别占下面一大块。",
  ],
  "task-recurrence": [
    "每周太密了，改两周一次，林玫一个人跟就行。",
  ],
  "template-lifecycle": [
    "改进项下面补个责任人和截止时间，顺便照着开一篇「2026-12 离线队列积压复盘」。",
  ],
  "page-alias-favorite": [
    "Atlas 也放进收藏夹，顺便看下以前提到松果收件箱的笔记没断吧？",
  ],
  "duplicate-page-merge": [
    "十月京都那篇好像也有个空页重了 顺手清掉吧",
  ],
  "dangling-media-hydrate": [
    "编辑部的故事挺值得重刷的 顺手标个力荐",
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
