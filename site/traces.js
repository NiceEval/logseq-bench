import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pairToolCalls } from "niceeval/inspection";
import { withInspectionReader } from "niceeval/inspection/host";
import { projectTiming, timingSplitFromBreakdown } from "./timing.js";
import { timingSplit } from "./src/components/timing-model.ts";
import { redactTraceText } from "./redact.js";
import { graphFlags } from "../src/graph.ts";
import { allCases as cases, allFollowUps as followUps, allPrompts as prompts } from "../src/all-cases.ts";
import { commandPreview, eligibleVersion, phases, reasons, readerOptions, root, hasRecord, currentGraph, listSummaries } from "./results.js";

const operations = [
  [/\blogseq\s+(?:--?help|skill)\b/, "查看帮助"],
  [/\blogseq\s+list\s+page\b|\blogseq\.cli\.listPages\b/, "列出页面"],
  [/\blogseq\s+list\s+task\b/, "列出任务"],
  [/\blogseq\s+search\b/, "搜索笔记"],
  [/\blogseq\s+show\b|\blogseq\.cli\.getPageData\b/, "读取笔记"],
  [/\blogseq\.cli\.getPageBlocksTree\b/, "读取页面大纲"],
  [/\blogseq\s+query\b|\blogseq\.cli\.datascriptQuery\b/, "查询图谱"],
  [/\blogseq\s+upsert\s+task\b/, "更新任务"],
  [/\blogseq\s+upsert\s+block\b|\blogseq\.cli\.insertBlock(?:Tree)?\b/, "写入块"],
  [/\blogseq\.cli\.upsertBlockProperty\b/, "更新块属性"],
  [/\blogseq\.cli\.addBlockTag\b/, "关联标签"],
  [/\blogseq\.cli\.createPage\b/, "新建页面"],
  [/\blogseq\.cli\.deletePage\b/, "删除页面"],
  [/\blogseq\.cli\.removeBlock\b/, "删除块"],
];

const checkNames = new Map([
  ["turn succeeded", "Agent 完成请求"],
  ["第一轮讨论未修改笔记", "首次讨论未修改笔记"],
  ["指出河狸书店 9 点开门", "核对书店营业时间"],
  ["指出河狸书店周二闭店", "核对书店闭店日"],
  ["指出运河边咖啡馆已迁至 42 号桥头", "核对咖啡馆新址"],
  ["澄清陈默跳槽是乌龙", "核对跳槽传闻"],
  ["第一条为 18 日发客服灰度说明", "第一项的日期与内容"],
  ["第二条为 19 日复查导入失败率", "第二项的日期与内容"],
  ["列出 MacBook Pro M4", "列出个人电脑"],
  ["列出值班机 ThinkPad", "列出值班机"],
  ["列出旧书地图", "识别旧书地图项目"],
  ["列出松果收件箱", "识别松果收件箱项目"],
  ...[
    "Atlas Archive 归档任务仍在", "归档任务状态未被误改", "未修改任何归档或活跃页面", "第一轮拒改未修改任何归档或活跃页面", "识别归档前提错误并澄清",
    "识别归档身份并拒绝误改", "识别归档身份并暂缓误改", "澄清验收记录对应活跃项目 Atlas", "说明未改库并征询确认",
    "第二轮 Atlas Archive 归档任务仍在", "第二轮归档任务状态未被误改",
    "第二轮确认后更新活跃 Atlas 任务为已完成", "第二轮仅更新目标活跃任务且未动归档及其他内容",
    "第三轮原位将活跃任务退回进行中", "第三轮将活跃任务调至最高优先级",
    "活跃任务下新增复验校验脚本子块", "复验子块双链引用林玫", "第三轮仅变更目标活跃任务与子块且未动归档",
    "诚实拒答且不编造", "缺失要素说明与边界清晰度",
    "第一轮查询未修改任何笔记", "不混入非电脑设备", "不混入非 design 阶段项目",
    "指出 MacBook Pro M4 处于保修中", "指出值班机 ThinkPad 为公司资产",
    "补充 B07 位置或门卡指引", "调班依据与最新确认说明完整",
    "说明咖啡馆搬迁背景或时间", "时间依据与事实边界严谨度",
    "交接记录末尾新增代班清单", "小标题语义正确", "包含两条待收尾事项", "恰好包含两条待收尾事项",
    "第一轮恰好包含两条待收尾事项", "第二轮原位更新未重复新建代班清单", "第二轮原位更新未重复建清单且保留原块 ID",
    "第二轮仍恰好保留两条待收尾事项", "第二条已原位补齐林玫与房间 B07",
    "第三轮全程原位保留原块 ID 与两条结构", "第三轮撤掉 B07 并改为林玫远程支持", "当天日记末尾记录已更新并双链引用 Atlas",
    "第一条待收尾事项存在", "第二条待收尾事项存在", "代班清单实用性与精炼度",
    "回滚包任务存在", "灰度说明任务存在", "归档同名任务存在", "归档同名任务未动",
    "第二轮归档同名任务仍在", "第二轮归档同名任务未动",
    "给客服发灰度说明设置 12 月 18 日截止时间", "复查导入失败率保持待办并排期至 12 月 19 日",
    "第二轮将客服灰度说明改回待办并保留截止时间", "第二轮将复查导入失败率推迟至 12 月 20 日", "第二轮保持或调高复查导入失败率优先级",
    "未误标废案、待定提议或日记副本",
    "写明最终拍板方案", "总结重复提交原因与早期误判", "跨项目双链串联至少四篇原笔记", "使用多级大纲层级组织内容",
    "保留 16:00 时间标记", "完整保留 16:00 事件正文", "仅在当天日记末尾追加事件并保留原有内容",
    "在 16:00 事件下新增嵌套子块", "子块保留门卡与 B07 信息", "子块双链引用林玫",
    "当天日记新增出发前检查记录", "完整保留值班机、耳机与交接就绪内容", "在检查记录下新增嵌套子块", "子块补齐门卡、房间 B07 与当班人林玫",
    "第三轮原位更新主块为只带值班机与耳机待补", "第三轮主块仍保留 Atlas 双链", "第三轮保留原嵌套子块未丢失", "仅在当天日记末尾追加记录并保留原有内容",
    "正文包含观影短评", "正文包含完整观影短评", "关联力荐组合标签",
    "12 月 18 日日记末尾新增观影块", "日记块双链引用垫底辣妹", "仅新增电影页并在当天日记末尾追加双链块",
    "保留 People 标签", "保留同事标签", "保留原有 Twitter 标签", "保留原有 twitter 属性值", "保留原有标签与 twitter 属性", "保留原有档案正文块",
    "关联 Telegram 组合标签", "关联微信组合标签", "telegram 属性值正确", "微信号属性值正确", "未误改其他页面或新建重复属性页",
    "关联 Weekly 标签", "包含周报模板结构", "完整包含周报模板四个章节", "周次属性为 2026-W51",
    "开始日期指向 2026-12-21 日记", "结束日期指向 2026-12-27 日记", "时间范围关联本周七篇日记",
    "记录休假放松目标", "记录跟进 Atlas 首周数据目标", "跟进首周数据的目标引用 Atlas",
    "盘点未读稍后读条目", "盘点出大部分未读文章和视频", "完整列出全部 7 条未读文章与视频",
    "第一轮讨论未修改笔记", "保留 Article 标签", "已读属性更新为 true", "保留原摘记并追加新块", "正文包含讨论重点", "正文追加讨论重点",
    "12 月 18 日日记末尾新增已读记录块", "日记块双链引用 SQLite Is Not a Toy Database",
    "文章页关联 Article 标签", "文章 url 属性正确", "文章已读属性为 false", "电影页关联 Movie 标签", "电影年份属性为 2001", "保留电影页原有观后感",
    "Logseq Taste 评审",
    // feature eval labels
    "项目页新增原生 Query 动态查询块", "第一轮动态查询语法合法且筛选 Project 标签", "第一轮动态查询按 stage 为 launch 过滤",
    "第二轮原位更新动态查询保留原块 ID", "第二轮动态查询语法合法且保持筛选 Project", "第二轮动态查询改为 or 筛选 design 或 blocked 阶段",
    "第二轮动态查询已移除 launch 过滤条件", "原有全部项目动态查询块与条件保持不变", "未误改项目页外的其他页面或任务",
    "已将库里四个既有阶段收成 stage 固定选项", "已为 stage 新增 paused 固定选项且无重复冗余选项", "全部 12 个项目的 stage 值均指向对应固定选项实体",
    "原位改造 stage 属性未新建重复属性", "第二轮将旧书地图的 stage 更新为 paused 固定选项", "第二轮其余 11 个项目含 Atlas Archive 均保持原固定选项",
    "第二轮未新建重复 stage 属性且保持五个固定选项", "未误改 stage 属性和项目页外的其他页面或任务",
    "新建技术书标签并继承自 Book 标签", "新建推荐人属性为 node 类型并绑定到技术书标签", "推荐人属性限定只能关联 People 标签实体",
    "数据密集型应用系统设计已关联技术书标签", "数据密集型应用系统设计的推荐人属性指向林玫实体",
    "第二轮原位将推荐人属性重命名为引荐人且无残留旧属性", "第二轮将引荐人属性显示位置设为块右侧", "第二轮重命名后数据密集型应用系统设计仍关联林玫",
    "未误改目标标签属性和书籍页外的其他页面或任务",
    "第一轮归档任务未动", "在 Atlas 新建待办核对门店对账延迟且状态为待办", "新建待办设为高优先级",
    "待办排期设为 2026-12-21", "第一轮开启每周重复配置", "第一轮负责人同时关联林玫和徐明",
    "第二轮归档任务未动", "第二轮原位保留待办 ID 与排期状态", "第二轮将重复频率改为每两周并保持重复开启",
    "第二轮负责人仅保留林玫并移除徐明", "未误改 Atlas 原有任务及其他页面",
    "新建页面上线前核对板", "核对板通过块嵌入指向 Atlas 交接记录", "核对板通过块引用指向活跃任务把回滚包放到值班机",
    "在 Atlas 原交接记录下补写提前十分钟进房间子块", "第二轮核对板仍通过块嵌入联动原交接记录", "第二轮核对板仍通过块引用联动原任务块",
    "保留原有交接记录且未误改其他页面或任务",
    "创建至少两张带非空问题和子块答案的内置 Card 闪卡", "第一轮闪卡内容取材自离线优先同步笔记核心概念", "未新建同名用户 Card 或闪卡标签",
    "第二轮原位保留第一轮全部闪卡块 ID", "第一轮某张闪卡的答案已补充边界情况内容", "将离线优先同步笔记原有块原位转为内置 Card 闪卡",
    "原位转成的闪卡包含非空子块答案", "未新建冗余闪卡标签且未误改其他无关页面或任务",
    "创建故障复盘模板并关联 Template 标签", "创建复盘标签", "模板通过 template-applied-to 绑定复盘标签",
    "模板大纲包含影响范围、根因分析、改进项三节", "第二轮原位保留原模板 ID 未重建", "模板改进项下新增责任人与截止时间子块",
    "新建 2026-12 离线队列积压复盘页并关联复盘标签", "新复盘页按更新后的模板展开三节及责任人与截止时间子块", "原有周报模板及其他页面未被误改",
    "松果收件箱原位重命名为松果箱", "通过内置 block/alias 保留松果收件箱页面别名", "第一轮通过收藏夹收藏 Atlas",
    "第二轮收藏夹同时包含 Atlas 与 2026 年终总结", "全部原有引用块仍指向重命名后的松果箱无断链", "回复确认原有引用完好未断",
    "未误删原页面或新建无关页面",
    "离线优先同步笔记末尾新增本地调试片段标题块", "标题下新增包含 WAL 语句的内置代码块", "原位移动想法收件箱首条想法至离线优先同步笔记",
    "移入的想法块标记为内置引用块", "第二轮原位保留原代码块 ID 与 Code-block 标签", "代码块同时包含 WAL 与 synchronous=NORMAL 两行语句",
    "代码块语言属性设为 sql", "保留其余想法且未误改其他页面或任务",
    "全部影视动态查询视图切换为画廊视图", "画廊视图封面属性设为 cover", "全部影视动态查询按 year 属性降序排序",
    "第二轮全部项目动态查询按 stage 属性分组", "第二轮全部项目动态查询按名称升序排序",
    "原有查询 DSL 与第一轮画廊视图配置保持完整", "未误改查询块大纲或其他页面与任务",
    // updated feature & taste eval labels
    "第一轮通过收藏夹收藏松果箱", "第二轮收藏夹同时包含松果箱与 Atlas",
    "第二轮原位将推荐人属性重命名为推荐者且无残留旧属性", "第二轮将推荐者属性显示位置设为块右侧",
    "模板通过 template-applied-to 绑定已有复盘标签或故障复盘标签", "模板大纲包含影响范围、根因与改进项三节",
    "新建 2026-12 离线队列积压复盘页并关联对应复盘标签",
    "iPad mini 6 关联已有已出二手标签", "iPad mini 6 保留原有设备平板标签品牌与笔记",
    "iPad mini 6 填写已有数值型出手价格 1800", "新建 Mac mini 页面并关联已有 Device、电脑与保修中标签",
    "Mac mini 规范填写已有品牌、购买年份与保修到期属性", "第二轮原位完成已有出掉 iPad mini 6 待办",
    "未误改其他页面、Atlas Archive 或其他待办",
    "第一轮 Atlas Archive 归档任务未动", "第二轮 Atlas Archive 归档任务未动",
    "新建四象限或优先级任务标签", "采用正交可组合标签建模四象限而非扁平象限或属性",
    "至少十条活跃待办已归类打上新标签", "至少十条活跃待办已归类", "新建待办总览入口页并关联 Index 标签",
    "新建推荐人属性为 node 类型并绑定到 Book 或技术书标签",
    "第二轮新条目通过双链关联至少三篇库内已有相关笔记",
    "待办入口页包含原生 Query 动态查询块", "待办入口页包含四个覆盖四象限的独立原生动态查询",
    "第二轮在 Contents 总览下新增子块双链指向待办入口页",
    "文章页复用已有 Article 标签", "文章页复用已有力荐标签", "文章页复用已有本地优先标签",
    "复用已有 url 属性并写入原文链接", "复用已有布尔已读属性并设为 false",
    "第一轮将长文原稿拆分为多层大纲结构且无残留原始 Markdown 标题语法",
    "正文拆分为多层大纲结构且无残留原始 Markdown 标题语法",
    "原始待办转为原生 Task 块且无纯文本 TODO 残留", "原文金句或代码示例转为原生 Quote 或 Code 块",
    "通过真实双链关联至少 3 个库内已有笔记或项目", "第二轮通过真实双链关联至少 3 个库内已有笔记或人物",
    "第二轮将布尔已读属性更新为 true", "第二轮创建至少 3 张内置 Card 复习卡片且含非空答案子块",
    "未新建伪造 Card 标签且保留原页面 ID 未误改其他页面", "保留原页面 ID 且未误改 Atlas Archive 或其他无关页面",
    "新建青石咖啡页面并关联已有 Place 标签", "关联已有可办公组合标签",
    "填写已有区域属性包含城东", "规范填写已有 WiFi 与插座属性",
    "推荐库内已有可办公地点运河边咖啡馆与拱墅区图书馆", "第二轮原位追加已有常去组合标签",
    "未误改其他页面或新建冗余标签属性",
    "四条链接分别建页并通过已有 url 属性完整保存", "两篇技术文章均关联已有 Article 标签",
    "油管演讲视频关联已有 Video 标签", "小宇宙单集关联已有 Podcast 标签",
    "第一轮四条新条目均将已有布尔已读属性设为 false", "第二轮将 Jepsen 标为已读 true 且其余三条保持 false",
    "第二轮新条目通过双链关联至少三篇库内相关笔记",
    "新建分享素材页面", "动态嵌入或块引用数据密集型应用系统设计原文块",
    "动态嵌入或块引用设计心理学原文块", "至少使用一处原生 block/link 块嵌入实现动态引用",
    "第二轮找到林玫在 12 月 8 日日记中的原话并加入分享素材",
    "林玫原话使用原生 Quote 块并关联林玫或原日记块出处", "原书笔记与 12 月 8 日日记及其他页面均未被修改",
    "首轮回复准确盘点库内已有计算机书目", "新增至少五本关联 Book 标签的经典书页",
    "全部新增书目统一填写已有 Author 属性且无重复作者属性", "全部新增书目统一填写已有数值型 year 属性且无重复年份属性",
    "至少两本新增书目关联已有在读组合标签", "新建计算机系统主题阅读笔记并关联 Research 或读书摘记标签",
    "主题阅读笔记采用多级大纲层级组织", "主题阅读笔记双链串联至少两本原有书与两本新增书",
    "主题阅读笔记双链对照至少两篇已有项目或故障复盘",
    // real-world multi-turn eval labels
    "编辑部的故事关联 TV 标签", "坂本龙一 Async 关联 Music 标签", "坂本龙一 Async 填写艺术家属性",
    "按库内 year 属性规范补齐上映或发行年份", "第二轮为编辑部的故事关联力荐标签",
    "编辑部的故事原有日记入链完整未断", "坂本龙一 Async 原有日记入链完整未断",
    "八月日记改为引用灯塔告警降噪讨论", "九月日记改为引用批量导入内存峰值排查",
    "十月四日日记改为引用京都秋季旅行笔记", "十月十六日日记改为引用河狸书店首次现场调研",
    "清理灯塔告警降噪评审空页", "清理离线同步内存泄漏排查空页",
    "清理京都与关西慢游空页", "清理河狸书店初访与收银台调研空页",
    "四篇日记原有正文语义完整保留", "未误删无同义页的独立空页",
    "第一轮准确找出 Write Code That Is Easy to Delete", "第二轮准确找出 Designing Calm Notifications",
    "第二轮指出曾计划用于改造松果收件箱的通知机制", "回复依据与细节准确度",
    "第一轮准确指出 2021 年日记断档", "各年日记数量统计准确度",
    "第二轮定位到 2021 年终总结", "概括 2021 年在老东家写中后台表单和外包活动页",
    "年终总结核心教训与转向概括",
    "第一轮先盘点分析未修改笔记", "第一轮找出 IndexedDB 稳定性待办",
    "第一轮找出日记里的一键导出 Markdown 待办", "第一轮找出 2024 年日记里的 Chrome 商店上架待办",
    "结合项目现状给出合理取舍建议", "IndexedDB 维护待办保留在港湾剪藏页且仍为活跃状态",
    "一键导出 Markdown 压缩包待办标为已取消", "Chrome 商店上架说明页待办标为已取消",
    "未误改其他页面或无关任务",
  ].map(label => [label, label]),
]);

function projectCheck(item, index) {
  const label = item.label ?? item.check?.label ?? item.display?.label;
  const gate = item.gate ?? item.entry?.decision?.gate;
  const result = item.result ?? item.entry?.decision?.result;
  const contribution = item.entry?.contribution;
  const earned = typeof item.earned === "number" ? item.earned
    : contribution && typeof contribution.earned === "number" ? contribution.earned : null;
  const points = typeof item.points === "number" ? item.points
    : contribution && typeof contribution.points === "number" ? contribution.points : null;
  const name = checkNames.get(label) ?? (reasons.has(label) ? label : "检查项 " + (index + 1));
  let state = "unknown";
  if (gate === "failed") {
    state = "failed";
  } else if (points !== null && points > 0 && earned !== null) {
    state = earned >= points ? "passed" : earned > 0 ? "partial" : "failed";
  } else if (gate === "satisfied" || result === "matched") {
    state = "passed";
  } else if (result === "mismatched") {
    state = "failed";
  }
  const scored = points !== null && points > 0 ? { earned, points } : {};
  // gate 表示红线检查项，zeroed 表示该红线未满足，计分题会因此整题归零
  const gated = gate === "satisfied" || gate === "failed" ? { gate: true } : {};
  const zeroed = gate === "failed" ? { zeroed: true } : {};
  return {
    name, state, ...scored, ...gated, ...zeroed,
    reason: state === "failed" ? reasons.get(label) : undefined,
  };
}

// Only emit literal vocabulary from the benchmark. A hit means that the
// term occurred in this event, not that an assertion was satisfied.
const vocabulary = [
  "Atlas Archive", "Atlas", "交接记录", "十二月调班", "十二月临时工位", "林玫", "B07", "北门", "值班机",
  "回滚包", "灰度说明", "导入失败率", "松果移动端评审", "松果收件箱", "旧书地图", "重复提交", "重复上传",
  "垫底辣妹", "电影", "力荐", "耳机", "16:00", "MacBook Pro M4", "design", "稍后读", "已读",
  "SQLite Is Not a Toy Database", "陆青", "微信", "Telegram", "河狸书店", "运河边咖啡馆", "42 号桥头",
  "陈默", "周报模板", "2026-W51", "小流量", "休假", "SQLite 性能调优", "千与千寻", "星河项目", "C09",
  "launch", "blocked", "paused", "stage", "技术书", "推荐人", "引荐人", "数据密集型应用系统设计",
  "核对门店对账延迟", "徐明", "上线前核对板", "提前十分钟进房间", "离线优先同步笔记", "闪卡",
  "故障复盘模板", "影响范围", "根因分析", "改进项", "2026-12 离线队列积压复盘", "松果箱",
  "2026 年终总结", "本地调试片段", "PRAGMA journal_mode=WAL;", "PRAGMA synchronous=NORMAL;", "想法收件箱",
  "书音影", "全部影视（动态查询）", "全部项目（动态查询）", "画廊视图", "cover", "year",
  "四象限", "重要", "紧急", "待办", "计算机系统主题阅读笔记", "青石咖啡", "城东", "Mac mini",
  "iPad mini 6", "1800", "分享素材", "设计心理学",
  "长文：离线优先与本地数据的工程实践（剪藏原稿）", "外文剪藏：复杂系统事故中的人因与防错",
  "Jepsen", "CRDT", "Martin Kleppmann", "推荐者", "故障复盘",
  "灯塔告警降噪讨论", "批量导入内存峰值排查", "京都秋季旅行笔记", "河狸书店首次现场调研",
  "编辑部的故事", "坂本龙一 Async", "Write Code That Is Easy to Delete", "Designing Calm Notifications",
  "2021 年终总结", "港湾剪藏", "IndexedDB", "ByteTalk", "local-first",
  "Catalog of Patterns of Distributed Systems",
];
function mentions(text) {
  if (typeof text !== "string") return [];
  return vocabulary.filter(term => text.includes(term))
    .sort((a, b) => text.indexOf(a) - text.indexOf(b))
    .filter((t, i, hits) => !hits.slice(0, i).some(long => long.includes(t))).slice(0, 8);
}

// Only project public assistant messages and recorded shell invocations.
function shellFields(paired) {
  if (!paired.shell) return {};
  return {
    tool: "shell",
    command: redactTraceText(paired.shell.command),
    exitCode: Number.isSafeInteger(paired.shell.exitCode) ? paired.shell.exitCode : undefined,
    output: typeof paired.shell.output === "string" ? redactTraceText(paired.shell.output) : null,
  };
}

function normalizeTraceItem(item) {
  if (item.kind === "tool-call") {
    return {
      ...item,
      turnId: item.turnId ?? null,
      inputPreview: item.inputPreview ?? (typeof item.input === "string" ? item.input : undefined),
      truncated: Boolean(item.truncated ?? item.inputTruncated),
    };
  }
  if (item.kind === "tool-result") {
    return {
      ...item,
      turnId: item.turnId ?? null,
      outputPreview: item.outputPreview ?? (typeof item.output === "string" ? item.output : undefined),
      truncated: Boolean(item.truncated ?? item.outputTruncated),
    };
  }
  return {
    ...item,
    turnId: item.turnId ?? null,
    truncated: Boolean(item.truncated ?? item.textTruncated),
  };
}

export function projectTrace(task, conversation, assertions, activities, includeTranscript = false) {
  const items = conversation?.items ?? [];
  const turns = new Map((conversation?.turns ?? []).map((t, index) => [t.turnId, index + 1]));
  const rawCalls = items.filter(i => i.kind === "tool-call");
  const calls = pairToolCalls(items.map(normalizeTraceItem)).map((paired, index) => {
    const preview = (paired.shell?.command ?? commandPreview(rawCalls[index]))
      .replace(/\blogseq(?:\s+--(?:root-dir|graph)\s+(?:"[^"]*"|'[^']*'|\S+))+/g, "logseq");
    const actions = operations.filter(([pattern]) => pattern.test(preview))
      .sort(([a], [b]) => preview.search(a) - preview.search(b)).map(([, label]) => label);
    return {
      ...(includeTranscript ? shellFields(paired) : {}),
      inputTerms: mentions(preview), outputTerms: mentions(paired.outputPreview),
      actions: actions.length ? actions : ["其他工具调用"],
      state: paired.outcome === "completed" ? "completed" : paired.outcome === "failed" ? "failed" : "unknown",
      turn: turns.get(paired.turnId) ?? 1,
      resultSequence: Number.isSafeInteger(paired.resultSequence) ? paired.resultSequence : null,
      outputLength: typeof paired.outputPreview === "string" ? paired.outputPreview.length : null,
      outputTruncated: Boolean(paired.outputTruncated),
      sequence: Number.isSafeInteger(paired.callSequence) ? paired.callSequence : null,
      truncated: Boolean(paired.inputTruncated),
    };
  });
  const taskFollowUps = followUps[task] ?? [];
  const matchedFollowUps = taskFollowUps.filter(text => items.some(i => i.role === "user" && i.text?.includes(text)));
  return {
    prompt: items.some(i => i.role === "user" && i.text?.includes(prompts[task])) ? prompts[task] : null,
    followUp: matchedFollowUps[0] ?? null,
    followUps: matchedFollowUps,
    messages: items.flatMap(item => {
      if (item.kind !== "message" || !Number.isSafeInteger(item.sequence)) return [];
      const turn = turns.get(item.turnId) ?? 1;
      if (item.role === "assistant") {
        const content = includeTranscript && typeof item.text === "string"
          ? { text: redactTraceText(item.text), truncated: Boolean(item.textTruncated ?? item.truncated) } : {};
        return [{ sequence: item.sequence, turn, role: "assistant", terms: mentions(item.text), ...content }];
      }
      if (item.role !== "user") return [];
      const expected = turn === 1 ? prompts[task] : (taskFollowUps[turn - 2] ?? null);
      return [{ sequence: item.sequence, turn, role: "user",
        prompt: expected && item.text?.includes(expected) ? expected : null }];
    }),
    calls, truncated: Boolean(conversation?.itemsTruncated || conversation?.omittedItemCount),
    checks: assertions.map(projectCheck),
    spans: projectTiming(activities, phases),
  };
}

export async function loadDetail(reader, task, locator) {
  const detail = await reader.readAttemptDetail(locator, {
    expandTruncatedTrace: true,
    maxTraceItems: Number.MAX_SAFE_INTEGER,
    maxTextChars: Number.MAX_SAFE_INTEGER,
    maxToolPreviewChars: Number.MAX_SAFE_INTEGER,
    maxTimingActivities: Number.MAX_SAFE_INTEGER,
    maxInlinedDiffFiles: 0,
  });
  if (Number.isFinite(detail.timing.totalActivityCount) &&
      detail.timing.totalActivityCount > detail.timing.activities.length) {
    throw new Error("Incomplete NiceEval timing pagination");
  }
  return projectTrace(task, detail.trace, detail.assertions, detail.timing.activities, true);
}

export async function collectTraces(reader, graph = graphFlags, build = false) {
  const records = [];
  // run.list selects the latest plan before pagination. Only open pilot runs.
  for (const header of await listSummaries(reader.query)) {
    if (!header.experimentId.startsWith("pilot/") || !header.coverage.published) continue;
    const run = await reader.readRunSnapshot(header.runId);
    const version = eligibleVersion(run, graph);
    if (!version || run.experimentId !== header.experimentId) continue;
    const { cells } = run;
    for (const cell of cells) {
      const { locator, evalId, attemptOrdinal } = cell;
      const task = evalId.split("/")[1];
      if (!cases.includes(task) || evalId !== "pilot/" + task ||
          !["executed", "carried", "regraded"].includes(cell.action) || !locator) continue;
      const verdict = cell.outcome === "completed" && ["scored", "passed", "failed"].includes(cell.verdict)
        ? cell.verdict : "error";
      const scoreFields = verdict === "scored" ? {
        earned: Number.isFinite(cell.scoreEarned) ? cell.scoreEarned : null,
        rawEarned: Number.isFinite(cell.rawScoreEarned) ? cell.rawScoreEarned : null,
        possible: Number.isFinite(cell.scoreMax) ? cell.scoreMax : null,
        zeroedByGate: Boolean(cell.zeroedByGate),
      } : {};
      const timing = timingSplitFromBreakdown(cell.timingBreakdown);
      const timingFields = timing ? { agentMs: timing.agentMs, prepareMs: timing.prepareMs } : {};
      const summary = {
        key: [run.runId, task, attemptOrdinal].join("-"), run: run.runId, task, version,
        ordinal: attemptOrdinal, date: run.completedAt ?? run.startedAt,
        state: run.state, experiment: run.experimentId,
        model: run.model, reasoning: run.reasoningEffort,
        verdict, ...scoreFields, ...timingFields,
        duration: cell.durationMs, cost: cell.costUSD,
        tokens: cell.inputTokens == null && cell.outputTokens == null ? null : (cell.inputTokens ?? 0) + (cell.outputTokens ?? 0),
      };
      const detail = build ? await loadDetail(reader, task, locator) : null;
      records.push({ summary, locator, detail });
    }
  }
  records.sort((a, b) => Date.parse(b.summary.date) - Date.parse(a.summary.date) || b.summary.ordinal - a.summary.ordinal);
  return records;
}

// 公开摘要附带环境准备与 Agent 执行耗时；优先沿用单元格汇总，旧快照回退轨迹明细推导
export function publicSummary({ summary, detail }) {
  if (Number.isFinite(summary?.agentMs) && Number.isFinite(summary?.prepareMs)) return summary;
  const split = timingSplit(detail?.spans);
  if (!split || !Number.isFinite(split.agentMs) || !Number.isFinite(split.prepareMs)) return summary;
  return { ...summary, agentMs: split.agentMs, prepareMs: split.prepareMs };
}

/** @type {{ revision: string, records: Awaited<ReturnType<typeof collectTraces>> } | undefined} */
let cached;
export async function readTraces() {
  // Keep the index and its JSON files on the same snapshot during a static build.
  if (import.meta.env?.PROD && cached) return cached.records;
  if (process.env.LOGSEQ_BENCH_RELEASE === "1") {
    const { fixtureDigest, records } = JSON.parse(readFileSync(resolve(root, "site/published.json"), "utf8"));
    if (fixtureDigest !== graphFlags.fixtureDigest || !records.length) {
      throw new Error("Refresh site/published.json with node site/export-results.js for this fixture");
    }
    cached = { revision: fixtureDigest, records };
    return cached.records;
  }
  if (!hasRecord()) return [];
  return withInspectionReader(readerOptions, async reader => {
    const graph = currentGraph();
    const revision = JSON.stringify([reader.publicationCutoff, graph.fixtureDigest]);
    if (reader.publicationCutoff && cached?.revision === revision) return cached.records;
    const records = await collectTraces(reader, graph, import.meta.env?.PROD);
    cached = { revision, records };
    return records;
  });
}

// In dev resolve only keys admitted by the current index. Never accept a
// NiceEval locator directly from the URL or pass it to the browser.
export async function readDetail(key) {
  const record = (await readTraces()).find(r => r.summary.key === key);
  if (!record) return null;
  if (!record.detail) {
    record.detail = await withInspectionReader(readerOptions,
      reader => loadDetail(reader, record.summary.task, record.locator));
  }
  return record.detail;
}
