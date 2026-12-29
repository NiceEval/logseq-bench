// Fictional field notes from two years of independent software work and life in Hangzhou.
// Dates, people and evidence recur across notebooks. No wall clock, network or user data.
import type { Note, Page, Task } from "./schema.ts";

export const backgroundTags = [
  "读书摘记", "调研样本", "职场随记", "待核实", "复盘笔记", "用户反馈",
  "随手记", "踩坑", "灵感", "访谈原话", "报销凭证", "待归档",
];
export const background: Page[] = [];

const day = (i: number) => new Date(Date.UTC(2024, 11, 19 + i)).toISOString().slice(0, 10);
const link = (s: string) => "[[" + s + "]]";
const note = (title: string, ...children: (string | Note)[]): Note => ({
  title, ...(children.length ? { children: children.map(c => typeof c === "string" ? { title: c } : c) } : {}),
});
const tagged = (title: string, tag: string): Note => ({ title, tags: [tag] });
const page = (title: string, group: string, outline: Note[], tasks: Task[] = []) => {
  const record: Page = { title, group, outline, tasks, ...(group === "日记" ? { journal: title } : {}) };
  background.push(record);
  return record;
};
// A stable permutation keeps adjacency in the calendar independent of catalogue order.
function shuffled<T>(values: T[], seed: number) {
  const a = [...values];
  for (let i = a.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const task = (title: string, when: number, salt: number, ...steps: string[]): Task => ({
  title,
  status: when + 8 < 730 ? salt % 17 === 0 ? "todo" : salt % 43 === 0 ? "doing" : "done" : salt % 3 ? "todo" : "doing",
  priority: salt % 7 === 0 ? "high" : salt % 3 === 0 ? "medium" : "low",
  ...(salt % 4 === 1 ? { deadline: day(when + (salt % 13) + 1) } : {}),
  ...(steps.length ? { children: steps.map(s => note(s)) } : {}),
});

// Each project starts with a particular complaint and a piece of evidence.
// Rough proposals survive in old conversations even when the owner changes course.
const briefs = [
  ["港湾剪藏","灯塔夹","地铁上没网，刚存的两篇文章回家就没了","离线队列的重放日志","抓不到正文就拒绝收藏","先存链接再补正文","关掉飞行模式后连点三次分享","两台手机都只多出一条待读","重复链接"],
  ["树洞口述史","街角录音","阿婆不想让我把她孙子的名字放到网上","口述授权书的手写批注","把全部录音传上去做全文检索","本地保留原声，节选逐段征求许可","拿着纸稿找本人逐页确认","三段方言原声只在馆内播放","授权范围"],
  ["听海","小耳朵","我上次是听到桥洞那个故事，不是从第一集开始","播放器退出时的进度快照","按整集记录听过与否","保存章节和最后一句的时间码","戴着耳机切到另一台设备继续听","进度误差缩到半句话","断点续听"],
  ["旧书地图","巷子里","导航说开门，其实老板去年就搬走了","书店门口的搬迁告示","每季度重新爬一次地址","保留旧址并显示最近实访日期","让两位走访者沿老地址各走一遍","拱宸桥附近的三家旧店补了新址","地址过期"],
  ["山岚发票","小票袋","财务说我这张车票上个月已经报过","两次报销的 PDF 目录","靠附件名排重","只把发票代码和号码用作提醒","给同一张电子票换名再上传","退票红冲没有被挡掉","票据去重"],
  ["林间读书会","夜读","讨论到最后只有主持人的摘抄留下来了","群里的三轮报名接龙","开一个公共文档让大家一起写","两人轮值，一人记问题一人记原话","散场前给每人一分钟补一句","第一次到场的人也留下了问题","轮值记录"],
  ["小麦账本","面包房","我把试吃也算进了营业额","周末盘点的两张手写单","给所有出库都自动计价","单列损耗和赠品，日结只看实收","用试营业那天的流水重新打一次烊","现金和扫码收入终于能对齐","日结差额"],
  ["苔藓相册","晒相片","妈妈找不到过年那张全家福，照片全叫 IMG","相机和手机导出的目录树","按文件创建日期排照片","优先用拍摄时间，缺失的允许手填年份","混入几张扫描件和跨时区照片","老照片暂存在年份下面，没有伪造月份","照片归档"],
  ["潮汐日历","渔火","凌晨的航班在接机人那里变成了前一天","两封航空公司改签邮件","所有时刻都显示我电脑的时区","行程单保留起降地的本地时间","用夏令时切换当晚的航班演练","接机通知和落地牌一致","时差换算"],
  ["棱镜配色","眼镜盒","投屏时我分不清红点和绿点","会议室投影的实拍图","调高两个状态色的饱和度","图标和文字同时标记状态","换成灰度打印再问第一次来的同事","灰度版也能读懂异常清单","弱视可读性"],
  ["云阶排班","排排坐","代班之后我和小万都收到了夜班提醒","调班前后的两份排班截图","调班时直接改掉原排班","单独存换班记录，提醒取最后一次确认","模拟同一班次被转让两次","原班表留作结算，提醒只发一人","换班通知"],
  ["知了工单","回声箱","我连着发了三封邮件，为什么还要再讲一遍","客服转发过来的邮件链","按邮件标题合并会话","只跟邮件回复标识走，另留手动合并入口","从不同邮箱发两个同名主题","同名客户的附件没有串进来","邮件归并"],
  ["桂花跑团","晨风","我跑得慢，过两个红绿灯就找不到大家了","两次周六晨跑的轨迹","只发起跑和终点坐标","每隔两公里约一个收队点","让新人只看路线卡独自跟一次","最后一组在图书馆门口会合","路线提示"],
  ["桃核词卡","豆子","我记住了这个例句，换个语境还是不会用","一周错题本的照片","答对两次就判定掌握","隔天换个语境再问一次","抽出二十个旧词做口头复述","主动词汇和眼熟词分开了","复习间隔"],
  ["帆布清单","出门啦","两个人各带了一套炉具，却都忘了盐","上次露营回来写的补货单","每个人抄一份完整装备表","共用品认领到人，个人用品自己保管","出发前只按认领人清点公用箱","炉头少带一套，调味袋也带上了","共用品认领"],
  ["桥下放映","露天影院","每次下雨都得在四个群里解释一遍","上次改期后的报名记录","取消旧活动再建一场","改期沿用同一个活动链接","发一张旧海报让人扫码看时间","原先报过名的人不用再填一遍","活动改期"],
  ["纸船打印","印一份","打印到最后一页才发现脚注被裁掉了","装订店退回的样张","把所有字号一起缩小","把脚注留在正文同页，超长的转尾注","用双面模式打印带长注的那章","内页不再有半行文字掉到裁切线外","分页边界"],
  ["雪松备份","存一份","我看见绿灯就以为东西都在，结果恢复时缺了附件","移动硬盘里的恢复清单","看压缩包大小有没有变化","每月抽一个旧版本还原到空目录","拔掉网络只用上个月的硬盘恢复","两个缺图的目录被找了出来","可恢复性"],
  ["鱼尾检索","找一找","搜张老师会把所有姓张的人都翻出来","读者发来的十条失败搜索","每个字都做模糊匹配","人名优先整词，别名走独立词表","把原始查询打乱顺序重新搜","外号也能找到人，短姓不再抢第一位","中文分词"],
  ["云雀字幕","小抄","字幕总比说话晚一拍，后半段越来越明显","录屏开头和结尾的拍手声","整段平移半秒","按两处锚点校正时长偏差","分别在第一分钟和最后一分钟听一遍","重编码后尾段也能对上口型","音画同步"],
  ["北窗借阅","邻里书架","孩子们轮流借一本书，登记册上只能写一个人","社区中心的借书卡","把借书人写进书籍备注","每次借还各留一条记录","同一天先还后借再查欠书名单","丢书前最后一次交接有了着落","借阅历史"],
  ["蜂巢订阅","小报架","同一篇文章改个标题就又推送一次","三个订阅源的原始条目","以标题判断是否发过","保留来源标识，标题更新只改原条目","让作者在测试源上改两次标题","读过的文章没有跳回未读","订阅去重"],
  ["南风温室","浇花记","上次出差回来薄荷淹死了，三个人都帮我浇过水","花盆边的便利贴","每天早上给所有人发消息","先看土壤状态，照料后留下时间","周末临时换一个人照看阳台","耐旱的两盆不再跟薄荷一起浇","照料交接"],
  ["雾岛漫游","散步机","一进隧道地图就白了，离线包看着明明下载完了","山路上的手机录屏","只缓存最近看过的瓦片","打包路线两侧的底图和路口文字","出发前在地下车库重新打开路线","偏离原路也能看见下一个岔口","离线地图"],
  ["铜铃提醒","敲一下","开会时没理会提醒，之后再也没看到它","桌面通知中心的历史","每十分钟再响一次","未处理的提醒进入晚间收件箱","开专注模式错过两条到点通知","晚饭前还能找回未处理的两件事","提醒降噪"],
  ["雨巷导览","风物志","游客跟着录音拐进了居民家的院子","临街住户的留言","在旧录音结尾补一句说明","改从河边入口讲起，删去院内路线","跟不认识路的志愿者重走一遍","新路线绕开了私宅","导览边界"],
  ["蓝莓表单","签到宝","同一个家长填了两次才把两个孩子都报上","周末亲子课的签到表","一个手机号只能参加一次","联系人和参与人分两栏存","用同一位家长给双胞胎报名","导出的胸牌有两份，通知只发一条","家庭报名"],
  ["候鸟通勤","早班车","车到了我才知道临时站台在街对面","路口施工后拍的站牌","只在公告栏贴文字提醒","把临时站点标在原站点旁边","早高峰跟着提示从地铁口走过去","新来的同事赶上了第一班车","临时站点"],
  ["墨河批注","留个记号","文档一改版，我的批注就指到了另一段","作者修改前后的两份校样","按段落序号定位","用引文和左右两句重新定位","给第二节前面插入三段相似文字","找不到原句的批注进了人工核对区","引文锚点"],
  ["松风报表","看一眼","周一早上的数字和周五截的图不一样","两次导出的账期明细","每次打开都用最新口径重算","已发布的报表保留统计日和口径版本","让财务按上个月的规则重开旧报表","补录的数据单列在下一期","统计口径"],
].map(([name, old, quote, proof, draft, decision, trial, result, topic]) =>
  ({ name, old, quote, proof, draft, decision, trial, result, topic }));

const people = [
  ["顾西西","周以宁","陆扬","张可","宋瑜","苏云","余小满","张远","杨澄","尹沛"],
  ["郑承","钟南","韩苏","章玮","冯康","张捷","田诺","夏临","罗敏","卢齐"],
  ["彭蕊","傅文","邢青","陶语","沈然","冉悦","林笑","祝棠","徐婷","顾薇"],
  ["向卉","龚泽","姚水","严蕾","姜维","许可","胡歌云","孔乐","倪一","孟博"],
  ["鲍晶","唐洁","殷白","史禾","袁霁","柳橙","邹灿","温檬","邓英","袁圆"],
  ["顾远帆","王茜","辛元","苗子","方乐","鲁洁","邵莹","吉辰","祝唯","高莉"],
  ["盛朝","季平","江灵","安东","叶寻","沈隽","付华","边菁","谢晗","赵泓"],
  ["简墨","薛沫","何蕊","阮灵","樊舟","杜思","闵越","徐深","邵清","纪尧"],
].flat();
const roles = ["产品顾问","前端开发","现场观察员","合作方联络人","社区编辑","设计师","测试志愿者","项目协调"];
const nicknames = ["西西","Nina","Leo","可可","阿瑜","云姐","小满","远哥","小澄","Pei","阿承","老钟","Sue","章老师","康康","Jie"];
const nickname = (i: number) => nicknames[i] ?? ("小" + people[i].slice(-1));
const months = Array.from({ length: 25 }, (_, i) => new Date(Date.UTC(2024, 11 + i, 1)).toISOString().slice(0, 7));
const journalDays = shuffled(Array.from({ length: 725 }, (_, i) => i), 4837).slice(0, 500).sort((a, b) => a - b);
const journals = new Map<number, Page>();
for (const d of journalDays) journals.set(d, page(day(d), "日记", []));
const nearest = (d: number) => journalDays.find(t => t >= d) ?? journalDays.at(-1)!;
const diary = (d: number) => journals.get(nearest(d))!;
const pick = <T>(items: T[], i: number) => items[i % items.length];
const contact = (i: number) => people[i % people.length];

const venues = ["线上语音","运河边的面包店","工作室窗边","拱墅区图书馆","共享办公室","湖墅南路","社区活动室","电话","北门咖啡","视频连线","沿河散步"];
const meetings = ["走访","初版碰头","样本复核","方案争论","试用记录","回访","阶段回顾"];
const outcomes = ["暂停接单","已交付","修修补补","移交给志愿者","搁置","自用","不再维护","等下一批反馈"];
const notesByPerson: string[][] = people.map(() => []);
const byWeek: string[][] = Array.from({ length: 104 }, () => []);
const projects = briefs.map((b, i) => {
  const n = 3 + (i * 3) % 5;
  const start = i < 4 ? [525, 113, 418, 483][i] : (i * 127 + 18) % 610;
  const days = Array.from({ length: n }, (_, j) => nearest(start + Math.floor(j * Math.min(20, (718 - start) / n)) + (i + j) % 5));
  const lead = (i * 7) % 80;
  const crew = [lead, (lead + 13) % 80, (lead + 22) % 80, (lead + 35) % 80, (lead + 43) % 80];
  const path = [[0,3,5],[0,1,3,6],[0,2,3,4,5],[0,1,2,3,5,6],[0,1,2,3,4,5,6]][n-3];
  const calls = days.map((d, j) => day(d) + " " + (path[j] < 3 ? b.old : b.name) + " " + meetings[path[j]]);
  const topic = link(b.name);
  const owner = people[lead];
  const decisionDay = days[path.indexOf(3)];
  const state = i < 4 ? "维护中" : pick(outcomes, i);
  const actions = [
    "跟" + owner + "借一下" + b.proof, "把" + b.topic + "的复现过程发给" + nickname(crew[1]),
    "约" + nickname(crew[2]) + "一起试一遍" + b.old, b.trial,
    "给" + b.name + "补一条常见问题", "收好" + b.topic + "的原始记录，删掉群里那份",
    "把" + b.name + "的后续联系人改成" + nickname(lead),
  ];
  const changes = [
    ["一开始只记得这句", b.quote, "当时管它叫" + b.old, "要到了" + b.proof, "先约" + nickname(lead) + "把前因后果讲一下"],
    ["我的草图", b.draft, "对方说先别管界面，拿现成的材料走一次", "手头只有" + b.proof, "问问" + owner + "能不能拿到反例"],
    ["样本里的意外", b.proof, "把我自己做的那份挑出去，剩下的才算现场记录", "原话是「" + b.quote + "」", "第一反应还是" + b.draft],
    ["改主意了", "原来想" + b.draft + "，这版不做了", b.decision, "改叫" + b.name + "，旧群名暂时不动", "验收时要" + b.trial],
    ["动手试了", b.trial, "留了" + b.proof + "作对照", "观察到的变化：" + b.result, "请" + nickname(crew[1]) + "先别对外说已经解决"],
    ["回去问了问", b.result, "重新提起旧问题「" + b.quote + "」", owner + "认可现在的做法", "等下一轮再决定要不要扩大"],
    ["回头看", b.result, "后来采用的办法：" + b.decision, "之前低估了" + b.topic + "的影响", "后面由" + owner + "接手"],
  ];
  calls.forEach((name, j) => {
    const d = days[j], step = path[j], id = i * 7 + j;
    const who = crew[(j + 1) % crew.length];
    const [heading, a, c, e, f] = changes[step];
    const minutes = 15 + id * 7 % 49;
    const place = pick(venues, id);
    const line = topic + " · " + place + "，" + minutes + " 分钟";
    const participants = [link(owner), ...(who === lead ? [] : [link(people[who])]), "我"].join("、");
    const context = j ? "接上次 " + link(calls[j-1]) : "来由见 " + link(day(d));
    const outline = [
      [note(line), note(participants), note(heading, tagged(a, step ? "随手记" : "访谈原话"), c), note(e,f), note(context)],
      [note(participants + " 在" + place), note(context + "，" + topic), tagged(a, "职场随记"), note(heading, c, e, f)],
      [note(context), note(line, participants), note(a), note(c, e, f)],
      [note(heading, a, c), note(f), note("补记", e, context), note(topic + " · " + participants)],
    ][id % 4];
    if (step === 3 || step === 4) outline.push(note("样本留在" + place + "那份记录里", b.proof, "下次直接找" + link(people[crew[2]])));
    if (step === 6) outline.push(note("结项时的状态", state));
    const followup = ["发给", "单独问一下", "转给", "和", "找"][id % 5];
    const todos = [
      task(actions[step],d,id, "把结论留在" + b.name + "的记录里"),
      task("把"+b.topic + "的" + meetings[step] + "笔记" + followup.replace("和","拿去和").replace("找","拿去找") + nickname(who) + (id % 5 >= 3 ? "核对" : ""), d+1,id+1),
    ];
    if (step === 0) todos.pop();
    if (step === 6) todos.length = 0;
    page(name,"会议",outline,todos);
    diary(d).outline.push(note(pick(["散会了，","刚从" + place + "回来，","补个链接，","下午聊的 "],id) + link(name),
      pick([a,c,e,f],id+3), nickname(who) + "说下周再碰一下" + b.topic));
    byWeek[Math.floor(d/7)].push(link(name));
    for (const person of new Set([who,lead])) notesByPerson[person].push(link(name) + " · " + pick([a,c,e,f],id));
  });
  const notes = [
    note("最早的名字是" + b.old + "，对接 " + link(owner)),
    note("起因",tagged("「" + b.quote + "」","用户反馈"),link(calls[0])),
    note(day(decisionDay) + " 改口了", "先前的想法：" + b.draft, "商量下来：" + b.decision, link(calls[path.indexOf(3)])),
    note("拿什么来验证",b.trial,b.proof),
    note(state, b.result, "最近一次 " + link(calls.at(-1)!)),
  ];
  if (i % 2) notes.reverse();
  if (n >= 5) notes.push(note("散在各处的记录", ...calls.slice(1,-1).map(link)));
  const work = [
    task("整理" + b.old + "到" + b.name + "的改名说明",decisionDay,i,"搜旧名字确认还能找到材料","记一下没法改名的共享目录"),
    task("问" + owner + "要一份可公开的" + b.proof,decisionDay+1,i+1),
    task("回访" + b.name + "最早提意见的人",days.at(-1)!,i+2,"先复述一次当时的疑问",b.quote),
    task("更新" + b.topic + "的维护说明",days.at(-1)!+2,i+3),
  ];
  if (i < 4 || i % 3 === 2) work.push(task("和" + owner + "确认明年还要不要继续做" + b.name,729,i+4));
  page(b.name,"项目",notes,work);
  return {...b, i, days, calls, lead, state, start, decisionDay, actions};
});

const availability = ["上午九点前常在路上","习惯周四集中回邮件","电话聊完最好发一条文字总结","不接陌生号码，先留言","约午饭比开视频快","晚上陪孩子，不排会","喜欢先拿到纸样","只在周末接志愿活动","长文档先给一页摘要","直接发截图更容易对齐"];
const habits = ["喜欢旧唱片","养了一只叫粽子的猫","会带手冲壶出门","有空一起逛二手店","在学手语","家里种了好多蕨类","刚开始骑行","跑步不用手表","以前做过播客","正在搬家","喜欢吃酸的","周末去带小朋友画画","给社区做翻译"];
people.forEach((name,i) => {
  const conversations = notesByPerson[i];
  const friend = contact(i+9);
  const role = roles[Math.floor(i/10)];
  const source = pick(venues,i*7);
  const intro = nickname(i) + "，" + role + "，在" + source + "认识的";
  const notes = [note(intro),note(pick(availability,i*3)),note(pick(habits,i*5) + "，和" + link(friend) + "聊得来")];
  if (conversations.length) notes.push(note("一起做过",...conversations));
  if (i%3 === 0) notes.push(note("下次见面", "问一下" + friend + "上次介绍的那个活动还办不办", "带上次借的书"));
  page(name,"人物",notes,i%2 ? [task("约" + name + "在" + source + "碰个面", 42 + (i * 43) % 700, i)] : []);
});

// Questions I kept coming back to in interviews, reading and maintenance work.
// Not every essay is about the same set of projects.
const lenses = [
  ["失败样本","只留成功的例子，最后就只看得见愿意配合的人","找一个中途放弃的人听听理由","被忽略的反例"],
  ["操作录像","手停下来的地方往往比说出来的抱怨更有用","把犹豫的那几秒单独剪出来","第一次停顿"],
  ["复现条件","别人说没遇到过，可能只是起点不一样","把手里已经有的东西列出来再从头试一次","最小环境"],
  ["无障碍","在熟悉的场地闭着眼能走通，换个地方就不行了","换个没见过成品的人试试","谁被挡在门外"],
  ["纸上原型","写几个字比搭完整页面容易改主意","用两张纸交换一下先后次序","便签上画的草图"],
  ["证据链","合并后的结论没法反推每个人原来的意思","保留之前那一版，给改动标时间","原始记录在哪里"],
  ["归档成本","整理的力气不能超过下一次找东西省下的时间","隔一个月再找，看看会先搜哪个词","下次怎么找到它"],
  ["隐私边界","愿意跟我说和愿意公开完全是两件事","把准备分享的段落单独发给当事人","谁可以看到原件"],
  ["回归清单","只验证刚改过的部分，很容易把老路径弄坏","拿之前存下的坏例子跑一次","老问题会不会重现"],
  ["术语表","对方听懂了每一个字，脑子里可能是另一件事","把内部名字全部换成对方说过的话","他们怎么称呼它"],
  ["版本留痕","在群里改口，后来接手的人很难知道什么时候改的","把废弃的约定加上失效日期","旧约定什么时候失效"],
  ["可撤销性","能把结果退回去，人才愿意试一件不确定的事","抄下开始前的状态，测试一遍如何回去","做错了怎么撤回"],
  ["时间预算","排期里最容易漏掉的是等别人回消息的时间","把实际动手和来回确认分开记","等反馈花了多久"],
  ["命名习惯","旧名还留在搜索记录里，改名以后要能找回来","让用旧名字的人试着找新入口","别名和检索词"],
  ["交接成本","作者自己看得懂，不能说明接手的人也能继续","不说话，坐在旁边看新同事怎么接着做","第一次接手"],
  ["取样偏差","只在工作日白天走访会把另一群人过滤掉","找个周末再去原地等半小时","没来的人怎么想"],
  ["对照实验","演示里一次改了三处，没法判断是哪一处起效","先保留原来的材料，每次只改一件事","谁在当对照"],
  ["预测和实测","本来以为很直观，真做时大家都去找另外一个入口","先写下我的预测，完事后对照实际顺序","出乎意料的动作"],
  ["访谈提纲","问喜不喜欢太容易得到客气话","直接问上一次是什么时候、在哪里、怎么做的","从上一次说起"],
  ["边界案例","沉默有时意味着用户已经找到别的路走了","追问这次要是没人帮忙会怎么办","临时绕路的办法"],
  ["维护窗口","急着上线的时候，每个人都以为以后有人接着管","把半年后谁负责写进交付清单","谁来收尾"],
  ["重复劳动","一个月只发生一次的事我总会忘记最初的步骤","把容易跳过的步骤写在工具旁边","第二遍怎么做"],
  ["局部优化","自己少点一步，可能让后面的人多补三张表","跟着资料走到最后一个接收人那里","省下的是谁的时间"],
  ["例外处理","为了罕见情况堆上一层设置，会让正常流程很难解释","先让人工处理例外，实际遇到再记一笔","要不要做成选项"],
  ["判断标准","说得过去和愿意签字确认之间还差一个具体场景","拿一个临界例子问双方是否接受","谁说了算"],
  ["共同记忆","会后各写一遍结论，能发现没听见的半句话","单独问两个参会的人各自记得什么","两份笔记的分歧"],
  ["回访节奏","刚解决时的满意和持续使用一段时间的满意不一样","先记下现在的判断，过两周再问","过一阵还用吗"],
  ["线下支持","共享链接打不开的时候，一张纸有时更可靠","拔掉网络再把交代的事情做完","没有网怎么办"],
  ["误差来源","几个小误差刚好抵消的时候，总数正确也说明不了什么","回到最小一笔明细重新手算","合计为什么对了"],
  ["解释成本","写了两屏帮助还是要人讲一次，多半是顺序不自然","先删掉最上面那段说明，看哪里最先卡住","第一次看懂用了多久"],
];
const studyByDay = new Map<number,string[]>();
const research = shuffled(Array.from({length:900},(_,i)=>i), 9813).slice(0,420);
research.forEach((pair,index) => {
  const p = projects[pair%30];
  const [angle, thought, method, question] = lenses[Math.floor(pair/30)];
  const who = contact(pair+3);
  const d = nearest(Math.min(724,p.decisionDay + (pair*17)%108));
  const title = pick([angle+"里的"+p.topic,p.topic+" · "+question,p.old+"笔记之"+angle,
    question+" · "+p.name,"重读"+p.name+"的"+angle,p.topic+"和"+angle],index);
  const source = link(pick(p.calls,index));
  const origin = link(p.name);
  const reader = link(who);
  const when = link(day(d));
  const text = [
    note("翻出" + origin + "那次的" + p.proof, source, "当时有人说「"+p.quote+"」"),
    note(pick(["重做"+p.name+"，我会先看"+angle,"要把"+angle+"放进"+p.old+"的试验里吗？",reader+"提的办法 · "+angle],pair),method,p.trial),
    note(p.topic+"这件事让我又想起"+angle,thought,"我原来跟"+reader+"说，打算"+p.draft),
    note(question+"？回头看 "+origin,p.decision,"从"+source+"往后，"+p.result),
    note(when + " 和" + reader + "讨论",question+"？","再找一份没有参与过"+p.old+"的人留下的记录"),
    note("想听听"+reader+"的意见 · "+question,p.topic+"还有没有别的解释？","拿"+p.proof+"再从"+angle+"的角度挑个错"),
  ];
  const order = shuffled(text,index*53+2);
  const first = pick(["记在"+when,"来自"+source,origin+" 的零碎想法",reader+"推荐回看的材料","再想想"+question],pair);
  const outline: Note[] = [tagged(first,pick(["读书摘记","随手记","踩坑","灵感","调研样本"],index))];
  if (index%19 !== 0) outline.push(...order.slice(0,2+index%5));
  if (!JSON.stringify(outline).includes(origin)) outline.push(note("相关 "+origin));
  if (index%13===0) outline.push(note("当时的争论",note(p.draft, "后来决定 "+p.decision),note(p.trial,p.result)));
  const list = studyByDay.get(d) ?? [];
  list.push(link(title));
  studyByDay.set(d,list);
  page(title,"研究",outline,index%4 ? [] : [task("用"+p.name+"的材料重看"+angle,d,pair,method)]);
});

const routines = [
  ["南山路夜跑","西湖边","公里","把手表自动暂停关掉","后半程放慢一点","左脚那只鞋的鞋带又松了","买两双厚袜子"],
  ["阳台小菜园","花鸟市场","盆","修剪最老的两片叶子","查窗沿有没有积水","罗勒搬到朝东的窗台以后长得快","给薄荷换大盆"],
  ["骑行练习","运河绿道","公里","过桥前先换挡","检查前灯和尾灯","河边逆风，回来轻松多了","给车胎补气"],
  ["学做面包","家里厨房","克","先把酵母和盐分开","等面团回温再整形","下层的颜色比上层深","去买高筋面粉"],
  ["爸妈的老相片","老家阁楼","张","给相纸背面的字拍照","按原相册顺序装回去","有一张拍的是拆迁前的老邮局","打电话问姨妈照片里的人"],
  ["二手集市","天水巷口","件","给旧物贴上价签","收摊前跟摊主对账","带走的东西居然比拿来的还多","找一个结实的手提袋"],
  ["给家里做饭","朝晖菜场","元","先去鱼摊问今天有什么","路过豆腐店带一盒嫩豆腐","茄子放点醋比放糖好吃","把用完的香料写进购物单"],
  ["河边观鸟","西溪湿地","只","带上望远镜和小本子","出发前看水位","有只白鹭在芦苇边站了很久","找人认一下录到的鸟叫"],
  ["合唱练习","文化馆","小节","标出换气的位置","把低声部单独录一次","到副歌容易越唱越快","把谱子上的铅笔记号描清楚"],
  ["周末短途","城站","元","把票离线保存","给相机充电","车站对面的早餐摊还开着","把车票和住宿单放到一起"],
  ["手冲记录","小区烘焙店","克","先用温水润滤纸","等杯子凉一点再喝","多闷蒸几秒酸味柔和些","记下豆子的烘焙日期"],
  ["修理抽屉","五金店","元","量一下滑轨孔距","旧的螺丝留一套","边角要再磨圆一点","借一把合适的螺丝刀"],
  ["水彩速写","少年宫门口","张","留出天空最亮的部分","颜料干透再压暗部","第二张用了太多群青","把纸胶带装回画具包"],
  ["游泳打卡","城北体育馆","趟","先练两组换气","把泳镜收进小袋","今天靠窗这条泳道没什么人","重新查周末开放时间"],
  ["家庭开支","小区门口","元","翻一下支付记录","把外卖和买菜分开记","便利店那笔是替邻居垫的","把收据夹好再对账"],
];
const outings = new Map<number,string>();
const home = shuffled(Array.from({length:150},(_,i)=>i),723);
home.forEach((id,i) => {
  const d = journalDays[Math.floor(i*500/150)];
  const [activity,where,unit,prepare,follow,observation,todo] = routines[id%15];
  const date = day(d);
  const title = pick([activity+" · "+date,date+" "+where+"小记",activity+"手记 "+date,where+" "+date],id);
  const friend = contact(i*11+3);
  const amount = unit==="元" ? (i*23%217)+8 : unit==="克" ? (activity==="手冲记录" ? 13+i%9 : 220+i%147) : 2+i*7%13;
  const notes = [
    note(link(date)+"，和"+link(friend)+"约在"+where,prepare, "给"+nickname((i*11+3)%80)+"发个定位"),
    note(activity+"，"+amount+unit,tagged(observation,unit==="元"?"报销凭证":"随手记"),follow),
    note("下次",todo,pick(["周末别起太晚","约在午饭之前","下雨的话挪到下周","东西提前一晚收好","问问家里人要不要来"],i)),
  ];
  if (i%4===1) notes.pop();
  if (i%5===0) notes.reverse();
  if (i%3===0) notes.push(note("随身的东西","带的小本子写满了，最后几行在"+link(date),"照片发给了"+friend));
  const todos = [task(todo+"，"+date+" 那次的事",d,i+1)];
  if (i%3) todos.push(task("把"+where+"的照片发给"+friend,d+2,i+9,"挑清楚的那两张","去掉定位"));
  page(title,"生活",notes,todos);
  outings.set(d,link(title));
});

const weather = ["下过一阵雨","早上有雾","风特别大","难得放晴","太阳出来了","天一直阴着","傍晚开始飘雨","路面有点湿","云压得很低","晚霞很好看","今天没带伞","午后有风"];
const mornings = ["豆浆和咸饭团","片儿川","隔夜面包烤一下","鸡蛋饼加小葱","蒸红薯和黑咖啡","菜包子","楼下的馄饨","酸奶拌燕麦","白粥配酱瓜","鲜肉大包","油条和甜豆浆"];
const snippets = [
  "厨房灯的色温终于调好了","楼上搬家，电梯等了好几趟","邻居送了两颗柚子","图书馆二楼靠窗的位置空出来了","又忘了带门卡",
  "路口的花店换了招牌","等公交时听完了半集访谈","今天耳机没电，只好听路上的声音","菜场多了一家修拉链的小摊",
  "看见一只白猫在围墙上晒肚皮","把桌子往窗边挪了一点","中午和爸妈通了个电话","回来路上帮人指了两次路","今天没有开电视",
  "快递柜那边又要修路","出门绕路去还书了","早上起来发现手机没充上电","喝完茶才发现忘记加水","下班路上听了一会儿街头演唱",
  "洗衣服时翻出一张旧电影票","出门碰到送水师傅","久违地睡了个午觉","兜里那支笔又漏墨了","老家寄来了一包笋干",
];
const workverbs = ["核一下","重新画一遍","补写","给同事讲讲","收拾一下","回头再看","做个备份再改","拍一张","请人校对","翻译","删掉过时的","把遗漏的补到"];
const docs = ["走访记录","讨论提纲","操作顺序图","一页纸说明","收集表","早期方案","问题清单","样例截图","对照表","记录目录","访谈手稿","周报草稿","文档目录","反馈邮件","费用明细"];
const weeks = byWeek.map((_,w)=>day(w*7)+" 这一周");
const dated = (d:number) => projects.filter(p=>p.days[0] <= d && (p.days.at(-1)! + 75 >= d || p.i < 4));
const todoFor = (p:typeof projects[number], id:number, d:number) => {
  const doc = pick(docs,id);
  const friend = contact(id*17+3);
  return pick([
    "把"+p.name+"的"+doc+"发给"+friend, "提醒"+friend+"看一下"+p.name+"的"+doc,
    "找"+friend+"要"+p.old+"那份"+doc, p.name+"的"+doc+"还缺"+friend+"的签字",
    "约"+friend+"讨论"+p.topic+"的"+doc, "给"+friend+"演示"+p.name+"，带上"+doc,
    "核对"+day(d).slice(5)+"收来的"+p.name+doc, pick(workverbs,id)+p.name+"的"+doc,
  ],id);
};

journalDays.forEach((d,j) => {
  const journal = diary(d);
  const date = day(d);
  const available = dated(d);
  const p = pick(available.length ? available : [projects[4]], d * 17 + 7);
  const title = link(p.name);
  const id = (j*239+71)%503;
  const friend = contact(id);
  const [activity,where,,prepare,follow,observation,todo] = pick(routines,id);
  const before = d < p.decisionDay;
  const calls = p.calls.filter((_,idx)=>p.days[idx] <= d);
  const source = calls.length ? link(calls.at(-1)!) : title;
  const study = studyByDay.get(d);
  const hour = 8+id%4;
  const at = hour+"时"+String(d*13%60).padStart(2,"0")+"分";
  const first = pick([
    at+"，"+pick(weather,d)+"。早餐是"+pick(mornings,id),
    "从"+where+"绕过来，"+pick(weather,id)+"，路上多花了"+(4+id%18)+"分钟",
    "起晚了，"+pick(mornings,id)+"当午饭。"+pick(snippets,d),
    "在"+pick(venues,id)+"见到"+link(friend)+"。"+pick(weather,id*3),
    pick(snippets,id)+"，"+pick(weather,d)+"。",
  ],d);
  if (j%29===13 && !journal.outline.length && !study && !outings.has(d)) {
    journal.outline.push(note(first));
    return;
  }
  journal.outline.unshift(note(first));
  const work = [
    note("上午看了"+source, before ? "还没有定。有人提议"+p.draft : "目前就按这个来："+p.decision,
      "问"+link(friend)+"要一下"+p.topic+"那版"+pick(docs,id)),
    note(title+" 上次留下的问题", "对方说「"+p.quote+"」", tagged("还得再确认 "+p.proof+" 是不是最终版","待核实")),
    note("刚给"+link(friend)+"留了言，说的是"+p.topic, "拉回来看了一遍 "+source,
      before ? "先别把"+p.old+"的名字改掉" : "现在改叫"+p.name+"了，之前一直说的都是"+p.old),
    note("今天最耗时间的事是"+title+"的"+pick(docs,d),
      "在"+pick(venues,d+4)+"回看了"+p.proof, "待会儿要和"+nickname(p.lead)+"确认一下，"+p.trial+"要留多久"),
    note("下午 · "+source, "去掉"+p.topic+"那段重复的说明，挪到"+pick(docs,id),
      "一开始我以为"+p.draft+"就够了，还是有点想当然"),
  ];
  journal.outline.push(pick(work,id));
  if (study) journal.outline.push(note(pick(["读了几页，另记","今天查的材料","回头看这几条","拆到单独页面去了","睡前写的"],id)+" · "+date.slice(5),...study));
  if (outings.has(d)) journal.outline.push(note("另外记了一笔 "+outings.get(d)));
  if (id%4) journal.outline.push(note(pick(["下班以后","回家路上","睡前补一句","晚上","今天的小事"],j),
    pick(snippets,j*11)+"。"+pick([prepare,follow,observation],id)+"这件事也记一下。",
    "给"+link(friend)+"发了上回"+activity+"的照片，对方说"+pick(habits,id)));
  if (id%5===0) journal.outline.push(tagged("有空把"+p.topic+"的"+pick(docs,id)+"挪到 "+title+" 下面","待归档"));
  if (id%7===0) journal.outline.push(note("临时电话 "+link(contact(id+16)),
    "说起"+p.name+"那次碰头，我手边能找到的只有"+p.proof,"答应周五晚一点回电话，把"+pick(docs,d)+"发过去"));
  if (id%11===0) journal.outline.push(note("这周回顾先放 "+link(weeks[Math.floor(d/7)])));
  if (id%3!==0) journal.tasks.push(task(todoFor(p,id,d),d,id+1,...(id%5===1 ? [p.proof,"发给"+people[p.lead]+"过目"] : [])));
  if (id%3!==1) journal.tasks.push(task(pick([
    "提醒"+friend+"下次去"+where+"要"+prepare, "把"+activity+"的笔记整理给"+friend,
    "和"+friend+"约"+date.slice(5)+"那周的"+activity, "顺路到"+where+"，"+todo,
    "问"+friend+"周末要不要一起去"+where,
  ], j),d,id*3+5));
  if (id%3!==2) journal.tasks.push(task(pick([
    "补"+p.name+"在"+date.slice(5)+"的工时","把"+friend+"发来的"+p.topic+"资料归档",
    "给"+p.name+"做一次"+date.slice(5)+"的本地快照", "给"+friend+"回信，说清楚"+p.topic+"的事情",
    "清理"+p.old+"的旧附件，先问"+friend+"有没有副本",
  ], id),d+1,id+4));
});

weeks.forEach((title,w)=>{
  const entries = journalDays.filter(d=>Math.floor(d/7)===w);
  const d = entries.at(-1) ?? Math.min(724,w*7+6);
  const set = dated(d);
  const p = pick(set.length?set:projects,w*31);
  const friend = contact(w+8);
  const week = entries.map((t,i)=>note(link(day(t)),diary(t).tasks[0]?.title ?? diary(t).outline[0].title,
    ...(i===0 && outings.has(t) ? [outings.get(t)!] : [])));
  const active = entries.flatMap(t=>diary(t).tasks).filter(t=>t.status!=="done");
  const outline = [
    note(day(w*7)+" 至 "+day(d),...week),
    note("工作之外",pick(routines,w)[0]+"还想继续，问问"+link(friend)+"什么时候有空"),
    note("下周留给 "+link(p.name),"先找"+people[p.lead]+"拿"+p.proof,"不再把"+p.topic+"和别的需求挤到同一天"),
  ];
  if (byWeek[w].length) outline.splice(1,0,note("本周开过的会",...byWeek[w]));
  if (active.length) outline.push(note("还在清单里，回来时核一下",...active.map(t=>t.title)));
  const work = [task(todoFor(p,w*5+9,d),d+2,w),task("把"+day(d).slice(5)+"那周的"+p.name+"周报转给"+friend,d,w+2)];
  if (w%4===1) work.pop();
  page(title,"周记",outline,work);
});
months.forEach((month,i)=>{
  const days = journalDays.filter(d=>day(d).startsWith(month));
  const last = days.at(-1)!;
  const list = weeks.filter(t=>t.startsWith(month));
  const earned = days.flatMap(d=>diary(d).tasks).filter(t=>t.status==="done");
  const topic = pick(routines,i);
  const outline = [
    note(month+" 一共记了"+days.length+"天",...list.map(link)),
    note("比较想留的几件事", ...days.filter(d=>outings.has(d)).slice(0,4).map(d=>outings.get(d)!)),
    note("月底划掉了"+earned.length+"条", ...earned.slice(-3).map(t=>t.title)),
    note("下次带上"+link(contact(i+15))+"去"+topic[1],topic[3],topic[5]),
  ];
  page(month+" 月底回看","月记",outline,[task("备份"+month+"的录音和相片",last,i),task("对一遍"+month+"的银行卡流水",last+2,i+3)]);
});
for (let i=0;i<16;i++) {
  const d = journalDays[i * 31 + 9];
  const p = pick(dated(d).length ? dated(d) : [projects[4]],i*7+3);
  const recent = journalDays.filter(t=>t<=d).flatMap(t=>studyByDay.get(t)??[]).at(-1);
  const collected = journalDays.filter(t=>t<=d).slice(-5).flatMap(t=>diary(t).tasks).slice(-4);
  const outline = [note("这几天零散抄的东西，来不及分类",link(day(d)),...collected.map(t=>t.title)),
    tagged("下回聊到"+link(p.name)+"给他们看看 "+(recent ?? p.proof),"灵感"),
    note("当时在"+pick(venues,i)+"听来的", "问问"+link(contact(i*5))+"知不知道"+p.old+"和"+p.name+"是不是同一个东西")];
  page(day(d)+" 口袋本","收件箱",outline,[task("整理"+day(d)+"随手记的电话号码",d,i)]);
}
// Short notes in the same week that link the release to earlier, unrelated work.
diary(718).outline.push(note("下周得给 [[Atlas]] 腾出半天。[[港湾剪藏]] 那个离线问题也是断网以后连点了几次才重现的。"));
diary(722).outline.push(note("翻到 [[Atlas Archive]] 的旧记录，把翻页的地方折了一下。最新名单要看 [[值班通讯录]]。"));
