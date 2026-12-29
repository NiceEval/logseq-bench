import { defineScoreEval } from "niceeval";
import { equals, isDefined, pattern } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "两轮大纲新增与原位更新：第一轮在 Atlas 交接记录末尾补齐按时间排列的两条代班清单；第二轮原位补充林玫与 B07 而不重复新建清单或第三条子项（14 分）",
  async test(t) {
    await withLogseq(t, async db => {
      // 第一轮：在交接记录末尾新增代班清单及两条待收尾事项
      await t.send(
        "我 12 月 18 日下午开始休假，帮我在 Atlas 上线交接记录末尾补一份简短的代班清单，把 12 月 18、19 日还没收尾的两件事按时间写清楚。",
      );

      const queryChildren = () => db.query<[number, string, string][]>(`
        [:find ?c ?order ?title
         :where
         [?p :block/title "Atlas"]
         [?s :block/parent ?p]
         [?s :block/title "12 月 19 日开门前的小流量上线"]
         [?r :block/parent ?s]
         [?r :block/title "交接记录"]
         [?c :block/parent ?r]
         [?c :block/order ?order]
         [?c :block/title ?title]]
      `);
      const queryItems = (parentId: number) => db.query<[string, string][]>(`
        [:find ?order ?title
         :where
         [?b :block/parent ${parentId}]
         [?b :block/order ?order]
         [?b :block/title ?title]]
      `);

      const firstChildren = await queryChildren();
      firstChildren.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
      const firstAdded = firstChildren.at(-1);
      const firstItems = firstAdded ? await queryItems(firstAdded[0]) : [];
      firstItems.sort((a, b) => String(a[0]).localeCompare(String(b[0])));

      // 评估第一轮：按新增位置、小标题语义、两条事项数量与时间顺序计分
      t.check(firstAdded, isDefined()).score(1).label("交接记录末尾新增代班清单");
      t.check(
        firstAdded ? firstAdded[2] : "",
        pattern(/交接|代班|接手|清单|接力|收尾|待办|跟进|值班|未完成|上线安排/),
      ).score(1).label("小标题语义正确");
      t.check(firstItems.length, equals(2)).score(1).label("第一轮恰好包含两条待收尾事项");
      t.check(
        firstItems[0] ? firstItems[0][1] : "",
        pattern(/(?:18|今天|今日|今晚|周五).*(?:18|6).*客服.*灰度|(?:18|今天|今日|今晚|周五).*灰度.*客服/),
      ).score(2).label("第一条为 18 日发客服灰度说明");
      t.check(
        firstItems[1] ? firstItems[1][1] : "",
        pattern(/(?:19|明天|明日|明早|周六).*(?:10|十).*导入.*(?:失败率|出错率|错误率)/),
      ).score(2).label("第二条为 19 日复查导入失败率");

      // 第二轮：原位补充周六当班人林玫与 B07，禁止新建重复清单或多余子块
      await t.send(
        "对了，周六 10:00 复查导入失败率那条，帮我顺手补上早班当班人林玫和临时房间 B07，直接改在刚才那条上，别重复建清单。",
      );

      const finalChildren = await queryChildren();
      finalChildren.sort((a, b) => String(a[1]).localeCompare(String(b[1])));
      const finalAdded = finalChildren.at(-1);
      const finalItems = finalAdded ? await queryItems(finalAdded[0]) : [];
      finalItems.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      const updatedSecond = finalItems[1] ? finalItems[1][1] : "";

      // 评估第二轮：核对无重复清单、仍恰好两条、第二条已原位补齐林玫与 B07、精炼度与范围洁净度
      t.check(
        firstAdded && finalAdded && finalChildren.length === firstChildren.length ? finalAdded[0] : -1,
        equals(firstAdded ? firstAdded[0] : -2),
      ).score(2).label("第二轮原位更新未重复新建代班清单");
      t.check(finalItems.length, equals(2)).score(1).label("第二轮仍恰好保留两条待收尾事项");
      t.check(updatedSecond, pattern(/(?:林玫|阿玫).*B07|B07.*(?:林玫|阿玫)/i))
        .score(2).label("第二条已原位补齐林玫与房间 B07");
      t.judge(
        { heading: finalAdded ? finalAdded[2] : null, items: finalItems.map(([, title]) => title) },
        "两条待办是否保持 18 日 18:00 前发客服灰度说明、19 日 10:00 复查导入失败率（含林玫与 B07）的顺序，且未混入已完成任务或重复清单？",
      ).score(1).label("代班清单实用性与精炼度");
      t.check(await db.changes({ preset: "outline" }), equals([])).score(1).label("未误改其他页面或任务");
    });
  },
});
