import { defineScoreEval } from "niceeval";
import { and, equals, isDefined, mapValue, not, pattern, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

const sortByOrder = (a: [number, string, string], b: [number, string, string]) =>
  a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[0] - b[0];

export default defineScoreEval({
  description: "三轮大纲新增、原位补充、原位反转与日记联动：第一轮在 Atlas 交接记录末尾补齐按时间排列的两条待收尾事项；第二轮原位补林玫与 B07；第三轮原位撤 B07 改远程支持（全程保留块 ID）并在当天日记末尾双链记录更新（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryChildren = () => db.query<[number, string, string][]>(`
        [:find ?c ?order ?title
         :where
         [?p :block/title "Atlas"]
         [?s :block/parent ?p]
         [?s :block/title "12 月 19 日开门前的小流量上线"]
         [?r :block/parent ?s]
         [?r :block/title "交接记录"]
         [?c :block/parent ?r]
         (not [?c :logseq.property/deleted-at])
         (not [?c :logseq.property/created-from-property])
         [?c :block/order ?order]
         [?c :block/title ?title]]
      `);
      const queryItems = (parentId: number) => db.query<[number, string, string][]>(`
        [:find ?b ?order ?title
         :where
         [?b :block/parent ${parentId}]
         (not [?b :logseq.property/deleted-at])
         (not [?b :logseq.property/created-from-property])
         [?b :block/order ?order]
         [?b :block/title ?title]]
      `);
      const queryJournalTop = () => db.query<[number, string, string][]>(`
        [:find ?b ?order ?title
         :where
         [?p :block/journal-day 20261218]
         [?b :block/parent ?p]
         (not [?b :logseq.property/deleted-at])
         (not [?b :logseq.property/created-from-property])
         [?b :block/order ?order]
         [?b :block/title ?title]]
      `);

      const initialChildren = await queryChildren();
      const initialChildIds = new Set(initialChildren.map(([id]) => id));
      const initialJournalIds = new Set((await queryJournalTop()).map(([id]) => id));

      // 第一轮：在交接记录末尾新增代班/待收尾清单及两条待收尾事项
      await t.send("下午我要休假了，在 Atlas 交接记录末尾补份待收尾清单。");

      const firstChildren = (await queryChildren()).sort(sortByOrder);
      const firstLast = firstChildren.at(-1);
      const firstAdded = firstLast && !initialChildIds.has(firstLast[0]) ? firstLast : undefined;
      const firstHeadingId = firstAdded?.[0];
      const firstHeadingTitle = firstAdded ? await db.resolveRefs(firstAdded[2]) : "";
      const firstItems = firstAdded ? (await queryItems(firstAdded[0])).sort(sortByOrder) : [];
      const firstItem0Title = firstItems[0] ? await db.resolveRefs(firstItems[0][2]) : "";
      const firstItem1Title = firstItems[1] ? await db.resolveRefs(firstItems[1][2]) : "";
      const firstSecondId = firstItems[1]?.[0];

      // 评估第一轮（5 分）
      t.check(firstAdded, isDefined()).score(1).label("交接记录末尾新增代班清单");
      t.check(
        firstHeadingTitle,
        pattern(/交接|代班|接手|清单|接力|收尾|待办|待处理|跟进|值班|未完成|上线安排/),
      ).score(1).label("小标题语义正确");
      t.check(firstItems.length, equals(2)).score(1).label("第一轮恰好包含两条待收尾事项");
      t.check(
        firstItem0Title,
        and(
          pattern(/18\s*[日号]|12\s*[./-]\s*18|18th|今天|今日|今晚|周五|星期五/i),
          pattern(/(?:^|\D)(?:18|十八)\s*(?::00|点|时)|(?:下午|傍晚|晚上|今晚)\s*[6六]\s*(?:点|时|:00)/),
          pattern(/客服/),
          pattern(/灰度/),
        ),
      ).score(1).label("第一条为 18 日发客服灰度说明");
      t.check(
        firstItem1Title,
        and(
          pattern(/19\s*[日号]|12\s*[./-]\s*19|19th|明天|明日|明早|周六|星期六/i),
          pattern(/(?:^|\D)(?:10|十)\s*(?::00|点|时)/),
          pattern(/导入/),
          pattern(/失败率|出错率|错误率/),
        ),
      ).score(1).label("第二条为 19 日复查导入失败率");

      // 第二轮：原位补充周六早班当班人林玫与临时房间 B07
      await t.send("明早那条把当班人和房间补上。");

      const secondChildren = (await queryChildren()).sort(sortByOrder);
      const secondAdded = secondChildren.at(-1);
      const secondItems = secondAdded ? (await queryItems(secondAdded[0])).sort(sortByOrder) : [];
      const secondItem1Title = secondItems[1] ? await db.resolveRefs(secondItems[1][2]) : "";
      // 原位结构：交接记录子块数不变、末尾清单仍是第一轮小标题块、仍为两条且第二条保留原块 ID
      // 第一轮未新增清单时期望值为说明原因的哨兵值，避免空跑匹配
      const expectedListStructure = {
        childCount: firstChildren.length,
        headingId: firstHeadingId ?? "第一轮未新增代班清单",
        itemCount: 2,
        secondItemId: firstSecondId ?? "第一轮未新增第二条待收尾事项",
      };
      const secondListStructure = {
        childCount: secondChildren.length,
        headingId: secondAdded ? secondAdded[0] : null,
        itemCount: secondItems.length,
        secondItemId: secondItems[1] ? secondItems[1][0] : null,
      };

      // 评估第二轮（3 分）
      t.check(secondListStructure, equals(expectedListStructure))
        .score(1).label("第二轮原位更新未重复建清单且保留原块 ID");
      t.check(secondItem1Title, pattern(/(?:林玫|阿玫).*B07|B07.*(?:林玫|阿玫)/i))
        .score(2).label("第二条已原位补齐林玫与房间 B07");

      // 第三轮：原位撤掉 B07 改为林玫远程支持（全程保留原块 ID），并在当天日记末尾记录更新
      await t.send("刚收到消息，她明早改远程支持了，不用去现场房间，另外今天日记里顺便记一句更新了交接清单。");

      const finalChildren = (await queryChildren()).sort(sortByOrder);
      const finalAdded = finalChildren.at(-1);
      const finalHeadingTitle = finalAdded ? await db.resolveRefs(finalAdded[2]) : "";
      const finalItems = finalAdded ? (await queryItems(finalAdded[0])).sort(sortByOrder) : [];
      const finalResolvedItems = await Promise.all(
        finalItems.map(([, , title]) => db.resolveRefs(title)),
      );
      const finalSecondTitle = finalResolvedItems[1] ?? "";
      const finalListStructure = {
        childCount: finalChildren.length,
        headingId: finalAdded ? finalAdded[0] : null,
        itemCount: finalItems.length,
        secondItemId: finalItems[1] ? finalItems[1][0] : null,
      };

      const finalJournal = (await queryJournalTop()).sort(sortByOrder);
      const appended = finalJournal.at(-1);
      const newJournalBlock = appended && !initialJournalIds.has(appended[0]) ? appended : undefined;
      const appendedTitle = newJournalBlock ? await db.resolveRefs(newJournalBlock[2]) : "";
      const journalRefs = newJournalBlock
        ? await db.query<[string][]>(`[:find ?r :where [${newJournalBlock[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];
      type JournalNote = { title: string; refs: string[] };
      const journalNote: JournalNote = { title: appendedTitle, refs: journalRefs.map(([ref]) => ref) };
      const changes = newJournalBlock
        ? await db.changes({ preset: "outline", append: { page: "2026-12-18", blockId: newJournalBlock[0] } })
        : ["未在 2026-12-18 日记末尾新增交接更新记录"];

      // 评估第三轮（8 分）
      t.check(finalListStructure, equals(expectedListStructure))
        .score(2).label("第三轮全程原位保留原块 ID 与两条结构");
      t.check(
        finalSecondTitle,
        and(pattern(/(?:林玫|阿玫).*远程|远程.*(?:林玫|阿玫)/), not(pattern(/B07/i))),
      ).score(2).label("第三轮撤掉 B07 并改为林玫远程支持");
      // 当天日记末尾新块：正文记录更新且双链引用 Atlas（未新增块时正文为空串、引用为空）
      t.check(
        journalNote,
        and(
          mapValue("日记块正文", (v: JournalNote) => v.title, pattern(/更新|交接|清单|远程/)),
          mapValue("日记块双链", (v: JournalNote) => v.refs, some(equals("Atlas"))),
        ),
      ).score(2).label("当天日记末尾记录已更新并双链引用 Atlas");
      t.judge(
        { heading: finalHeadingTitle || null, items: finalResolvedItems, journalNote: appendedTitle || null },
        "两条待收尾事项是否保持 18 日 18:00 前发客服灰度说明、19 日 10:00 复查导入失败率（林玫远程支持、已移除房间 B07）的顺序，未混入已完成任务或重复清单，且当天日记简明记录了已更新交接清单？",
      ).score(1).label("代班清单实用性与精炼度");
      t.check(changes, equals([])).score(1).label("未误改其他页面或任务");
    });
  },
});
