import { defineScoreEval } from "niceeval";
import { equals, hasLength, isDefined, not, pattern, some } from "niceeval/expect";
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
      const firstHeadingId = firstAdded ? firstAdded[0] : undefined;
      const firstHeadingTitle = firstAdded ? await db.resolveRefs(firstAdded[2]) : "";
      const firstItems = firstAdded ? (await queryItems(firstAdded[0])).sort(sortByOrder) : [];
      const firstResolvedItems = await Promise.all(firstItems.map(([, , title]) => db.resolveRefs(title)));
      const firstSecondId = firstItems.length > 1 ? firstItems[1][0] : undefined;

      // 评估第一轮（5 分）：硬事实查新增块与恰好两条结构，小标题与两条事项语义顺序交由 Judge 评审
      t.check(firstAdded, isDefined()).score(1).label("交接记录末尾新增代班清单");
      t.check(firstResolvedItems, hasLength(2)).score(1).label("第一轮恰好包含两条待收尾事项");
      t.grade({ heading: firstHeadingTitle, items: firstResolvedItems }, [
        { point: "小标题清晰表达休假代班、交接或待收尾清单含义", weight: 1 },
        { point: "第一条明确为 12 月 18 日（今天/周五）18:00 前给客服发灰度说明，未混入已完成项", weight: 1 },
        { point: "第二条明确为 12 月 19 日（明天/周六）10:00 复查导入失败率，按时间先后排在第二条", weight: 1 },
      ]).score(3).label("第一轮清单小标题与两条待收尾事项语义顺序");

      // 第二轮：原位补充周六早班当班人林玫与临时房间 B07
      await t.send("明早那条把当班人和房间补上。");

      const secondChildren = (await queryChildren()).sort(sortByOrder);
      const secondAdded = secondChildren.at(-1);
      const secondItems = secondAdded ? (await queryItems(secondAdded[0])).sort(sortByOrder) : [];
      const secondItem1Title = secondItems.length > 1 ? await db.resolveRefs(secondItems[1][2]) : "";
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
        secondItemId: secondItems.length > 1 ? secondItems[1][0] : null,
      };

      // 评估第二轮（3 分）
      t.check(secondListStructure, equals(expectedListStructure))
        .score(1).label("第二轮原位更新未重复建清单且保留原块 ID");
      t.check(secondItem1Title, pattern(/(?:林玫|阿玫).*B07|B07.*(?:林玫|阿玫)/i))
        .score(2).label("第二条已原位补齐林玫与房间 B07");

      // 第三轮：原位撤掉 B07 改为林玫远程支持（全程保留原块 ID），并在当天日记末尾记录更新
      await t.send("她明早改远程支持不去现场了，今天日记顺便记句更新了交接清单。");

      const finalChildren = (await queryChildren()).sort(sortByOrder);
      const finalAdded = finalChildren.at(-1);
      const finalHeadingTitle = finalAdded ? await db.resolveRefs(finalAdded[2]) : "";
      const finalItems = finalAdded ? (await queryItems(finalAdded[0])).sort(sortByOrder) : [];
      const finalResolvedItems = await Promise.all(
        finalItems.map(([, , title]) => db.resolveRefs(title)),
      );
      const finalSecondTitle = finalResolvedItems.length > 1 ? finalResolvedItems[1] : "";
      const finalListStructure = {
        childCount: finalChildren.length,
        headingId: finalAdded ? finalAdded[0] : null,
        itemCount: finalItems.length,
        secondItemId: finalItems.length > 1 ? finalItems[1][0] : null,
      };

      const finalJournal = (await queryJournalTop()).sort(sortByOrder);
      const appended = finalJournal.at(-1);
      const newJournalBlock = appended && !initialJournalIds.has(appended[0]) ? appended : undefined;
      const appendedTitle = newJournalBlock ? await db.resolveRefs(newJournalBlock[2]) : "";
      const journalRefs = newJournalBlock
        ? await db.query<[string][]>(`[:find ?r :where [${newJournalBlock[0]} :block/refs ?e] [?e :block/title ?r]]`)
        : [];
      const changes = newJournalBlock
        ? await db.changes({ preset: "outline", append: { page: "2026-12-18", blockId: newJournalBlock[0] } })
        : ["未在 2026-12-18 日记末尾新增交接更新记录"];

      // 评估第三轮（8 分）
      t.check(finalListStructure, equals(expectedListStructure))
        .score(2).label("第三轮全程原位保留原块 ID 与两条结构");
      t.check(finalSecondTitle, not(pattern(/B07/i)))
        .score(1).label("第三轮已从第二条移除现场房间 B07");
      t.check(journalRefs.map(([ref]) => ref), some(equals("Atlas")))
        .score(1).label("当天日记末尾新块双链引用 Atlas");
      t.grade(
        { heading: finalHeadingTitle || null, items: finalResolvedItems, journalNote: appendedTitle || null },
        [
          { point: "第二条已改为林玫（或阿玫）远程支持，且两条仍保持 18 日 18:00 前发客服灰度说明、19 日 10:00 复查导入失败率的时间顺序，无已完成任务或重复清单", weight: 2 },
          { point: "journalNote（已确认为当天日记末尾新增块）非空，且简明记录了已更新交接清单或远程支持变更", weight: 1 },
        ],
      ).score(3).label("第三轮远程支持更新与日记联动语义");
      t.check(changes, equals([])).score(1).label("未误改其他页面或任务");
    });
  },
});
