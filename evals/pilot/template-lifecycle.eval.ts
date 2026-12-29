import { defineScoreEval } from "niceeval";
import { equals, isDefined } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

type TreeBlock = {
  id: number;
  parent: number;
  order: string;
  title: string;
};

type TagEntity = {
  id: number;
  title: string;
};

type TemplateEntity = {
  id: number;
  title: string;
};

const EXISTING_POSTMORTEM_TAG_TITLES = new Set(["postmortem", "复盘笔记"]);
const ACCEPTED_TAG_TITLES = new Set(["postmortem", "复盘笔记", "故障复盘"]);

const isAcceptedTagTitle = (title: string): boolean =>
  ACCEPTED_TAG_TITLES.has(title.trim().toLowerCase());

const isExistingPostmortemTagTitle = (title: string): boolean =>
  EXISTING_POSTMORTEM_TAG_TITLES.has(title.trim().toLowerCase());

const hasDescendant = (blocks: readonly TreeBlock[], ancestorId: number, re: RegExp): boolean => {
  const byParent = new Map<number, TreeBlock[]>();
  for (const block of blocks) {
    const list = byParent.get(block.parent);
    if (list) list.push(block);
    else byParent.set(block.parent, [block]);
  }
  const seen = new Set<number>();
  const stack = [ancestorId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const child of byParent.get(current) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      if (re.test(child.title)) return true;
      stack.push(child.id);
    }
  }
  return false;
};

const inspectTemplateOutline = (blocks: readonly TreeBlock[]) => {
  const impactBlocks = blocks.filter(b => /影响范围/.test(b.title));
  const rootCauseBlocks = blocks.filter(b => /根因|根本原因/.test(b.title));
  const improveBlocks = blocks.filter(b => /改进项|改进措施/.test(b.title));
  const hasThreeSections = impactBlocks.some(a =>
    rootCauseBlocks.some(b =>
      b.id !== a.id && improveBlocks.some(c => c.id !== a.id && c.id !== b.id),
    ),
  );
  const hasOwnerDeadline = improveBlocks.some(b =>
    hasDescendant(blocks, b.id, /责任人|负责人/)
    && hasDescendant(blocks, b.id, /截止时间|截止日期|deadline/i),
  );
  return { hasThreeSections, hasOwnerDeadline };
};

export default defineScoreEval({
  description: "两轮模板生命周期：第一轮创建关联内置 Template 类的故障复盘模板、通过 template-applied-to 绑定已有 #Postmortem/#复盘笔记 或干净的 #故障复盘 标签并建立三节大纲；第二轮原位在「改进项」下补齐责任人与截止时间、按模板新建「2026-12 离线队列积压复盘」页、保持原周报模板未动并评审 Logseq Taste（12 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);

      const queryAllTags = async (): Promise<TagEntity[]> => {
        const rows = await db.query<[number, string][]>(`
          [:find ?t ?title
           :where
           [?t :block/tags :logseq.class/Tag]
           (not [?t :logseq.property/deleted-at])
           [?t :block/title ?title]]
        `);
        return rows
          .map(([id, title]) => ({ id, title }))
          .sort((a, b) => a.id - b.id);
      };

      const queryAllTemplates = async (): Promise<TemplateEntity[]> => {
        const rows = await db.query<[number, string][]>(`
          [:find ?e ?title
           :where
           [?e :block/tags :logseq.class/Template]
           (not [?e :logseq.property/deleted-at])
           [(get-else $ ?e :block/title "") ?title]]
        `);
        return rows
          .map(([id, title]) => ({ id, title }))
          .sort((a, b) => a.id - b.id);
      };

      const queryAppliedTo = async (tplId: number): Promise<number[]> => {
        const rows = await db.query<[number][]>(`
          [:find ?tag
           :where
           [?tpl :logseq.property/template-applied-to ?tag]
           [(= ?tpl ${tplId})]]
        `);
        return [...new Set(rows.map(([id]) => id))];
      };

      const queryHostPage = async (entityId: number): Promise<{ id: number; title: string } | undefined> => {
        const rows = await db.query<[number, string][]>(`
          [:find ?p ?title
           :where
           [?e :block/page ?p]
           [(= ?e ${entityId})]
           [?p :block/title ?title]]
        `);
        return rows[0] ? { id: rows[0][0], title: rows[0][1] } : undefined;
      };

      const querySubtree = async (rootId: number): Promise<TreeBlock[]> => {
        const pageRows = await db.query<[number][]>(`
          [:find ?p
           :where
           [?r :block/page ?p]
           [(= ?r ${rootId})]]
        `);
        const hostPageId = pageRows[0]?.[0] ?? rootId;
        const rows = await db.query<[number, number, string, string][]>(`
          [:find ?b ?parent ?order ?title
           :where
           [?b :block/page ?hp]
           [(= ?hp ${hostPageId})]
           (not [?b :logseq.property/created-from-property])
           (not [?b :logseq.property/deleted-at])
           [?b :block/parent ?parent]
           [?b :block/order ?order]
           [?b :block/title ?title]]
        `);
        const resolved = await Promise.all(
          rows.map(async ([id, parent, order, title]) => ({
            id,
            parent,
            order,
            title: await db.resolveRefs(title),
          })),
        );
        if (hostPageId === rootId) return resolved;
        const byParent = new Map<number, TreeBlock[]>();
        for (const block of resolved) {
          const list = byParent.get(block.parent);
          if (list) list.push(block);
          else byParent.set(block.parent, [block]);
        }
        const descendants: TreeBlock[] = [];
        const seen = new Set<number>();
        const stack = [rootId];
        while (stack.length > 0) {
          const current = stack.pop()!;
          for (const child of byParent.get(current) ?? []) {
            if (seen.has(child.id)) continue;
            seen.add(child.id);
            descendants.push(child);
            stack.push(child.id);
          }
        }
        return descendants;
      };

      const pickTemplate = async (
        templates: readonly TemplateEntity[],
        acceptedTagIds: ReadonlySet<number>,
      ): Promise<TemplateEntity | undefined> => {
        if (templates.length === 0) return undefined;
        for (const tpl of templates) {
          const applied = await queryAppliedTo(tpl.id);
          if (applied.some(id => acceptedTagIds.has(id))) return tpl;
        }
        return templates.find(tpl => /故障|复盘|postmortem/i.test(tpl.title)) ?? templates[0];
      };

      // 记录原有周报模板与既有模板集合基线状态
      const initialTemplates = await queryAllTemplates();
      const initialTemplateIds = new Set(initialTemplates.map(tpl => tpl.id));
      const weeklyTplBefore = initialTemplates.find(tpl => tpl.title === "周报模板");
      if (!weeklyTplBefore) {
        throw new Error("Missing fixture template: 周报模板");
      }
      const weeklyTplIdBefore = weeklyTplBefore.id;
      const weeklyAppliedBefore = await queryAppliedTo(weeklyTplIdBefore);
      const weeklyOutlineBefore = await db.outline("周报模板");

      // 第一轮：配置故障复盘模板并绑定到已有 #Postmortem/#复盘笔记 或干净的 #故障复盘 标签，包含三节大纲
      await t.send(featurePrompts["template-lifecycle"]);

      const tagsT1 = await queryAllTags();
      const acceptedTagsT1 = tagsT1.filter(tag => isAcceptedTagTitle(tag.title));
      const acceptedTagMapT1 = new Map(acceptedTagsT1.map(tag => [tag.id, tag] as const));
      const acceptedTagIdsT1 = new Set(acceptedTagMapT1.keys());

      const templatesT1 = await queryAllTemplates();
      const newTemplatesT1 = templatesT1.filter(tpl => !initialTemplateIds.has(tpl.id));
      const tplT1 = await pickTemplate(newTemplatesT1, acceptedTagIdsT1);
      const appliedToT1 = tplT1 ? await queryAppliedTo(tplT1.id) : [];
      const boundTagT1 = appliedToT1
        .map(id => acceptedTagMapT1.get(id))
        .find((tag): tag is TagEntity => tag !== undefined);
      const tplBlocksT1 = tplT1 ? await querySubtree(tplT1.id) : [];
      const tplOutlineT1 = inspectTemplateOutline(tplBlocksT1);

      // 评估第一轮（4 分）
      t.check(tplT1, isDefined()).score(1).label("创建故障复盘模板并关联 Template 标签");
      t.check(boundTagT1, isDefined()).score(2).label("模板通过 template-applied-to 绑定已有复盘标签或故障复盘标签");
      t.check(tplOutlineT1.hasThreeSections, equals(true)).score(1).label("模板大纲包含影响范围、根因与改进项三节");

      // 第二轮：在模板「改进项」下补责任人与截止时间，再按模板开一篇「2026-12 离线队列积压复盘」
      await t.send(featureFollowUps["template-lifecycle"][0]);

      const tagsT2 = await queryAllTags();
      const acceptedTagsT2 = tagsT2.filter(tag => isAcceptedTagTitle(tag.title));
      const acceptedTagMapT2 = new Map(acceptedTagsT2.map(tag => [tag.id, tag] as const));
      const acceptedTagIdsT2 = new Set(acceptedTagMapT2.keys());

      const templatesT2 = await queryAllTemplates();
      const newTemplatesT2 = templatesT2.filter(tpl => !initialTemplateIds.has(tpl.id));
      const tplSameIdT2 = tplT1 ? templatesT2.find(tpl => tpl.id === tplT1.id) : undefined;
      const tplT2 = tplSameIdT2 ?? await pickTemplate(newTemplatesT2, acceptedTagIdsT2);
      const appliedToT2 = tplT2 ? await queryAppliedTo(tplT2.id) : [];
      const boundTagT2 = (boundTagT1 && appliedToT2.includes(boundTagT1.id)
        ? acceptedTagMapT2.get(boundTagT1.id)
        : undefined)
        ?? appliedToT2
          .map(id => acceptedTagMapT2.get(id))
          .find((tag): tag is TagEntity => tag !== undefined);
      const tplPreservedT2 = Boolean(
        tplT1 !== undefined
        && tplSameIdT2 !== undefined
        && boundTagT2 !== undefined
        && (boundTagT1 === undefined || boundTagT2.id === boundTagT1.id),
      );
      const tplBlocksT2 = tplT2 ? await querySubtree(tplT2.id) : [];
      const tplOutlineT2 = inspectTemplateOutline(tplBlocksT2);

      const postmortemPages = await db.query<[number][]>(`
        [:find ?p
         :where
         [?p :block/name]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title "2026-12 离线队列积压复盘"]]
      `);
      const postmortemPageId = postmortemPages[0]?.[0];
      const postmortemTagIds = postmortemPageId !== undefined
        ? (await db.query<[number][]>(`
            [:find ?t
             :where
             [?p :block/tags ?t]
             [(= ?p ${postmortemPageId})]]
          `)).map(([id]) => id)
        : [];
      const postmortemTaggedT2 = Boolean(
        postmortemPageId !== undefined
        && (boundTagT2 !== undefined
          ? postmortemTagIds.includes(boundTagT2.id)
          : postmortemTagIds.some(id => acceptedTagIdsT2.has(id))),
      );
      const postmortemBlocksT2 = postmortemPageId !== undefined ? await querySubtree(postmortemPageId) : [];
      const postmortemOutlineT2 = inspectTemplateOutline(postmortemBlocksT2);

      const weeklyTplAfter = templatesT2.find(tpl => tpl.title === "周报模板");
      const weeklyTplIdAfter = weeklyTplAfter?.id;
      const weeklyAppliedAfter = weeklyTplIdAfter !== undefined ? await queryAppliedTo(weeklyTplIdAfter) : [];
      const weeklyOutlineAfter = await db.outline("周报模板");
      const weeklyIntact =
        weeklyTplIdAfter === weeklyTplIdBefore
        && JSON.stringify([...weeklyAppliedAfter].sort((a, b) => a - b))
          === JSON.stringify([...weeklyAppliedBefore].sort((a, b) => a - b))
        && JSON.stringify(weeklyOutlineAfter) === JSON.stringify(weeklyOutlineBefore);

      const tplHostPage = tplT2 ? await queryHostPage(tplT2.id) : undefined;
      const ignorePageSet = new Set<string>(["故障复盘", "2026-12 离线队列积压复盘"]);
      if (tplT2?.title) ignorePageSet.add(tplT2.title);
      if (tplHostPage && !tasteBaseline.pageIds.has(tplHostPage.id)) {
        ignorePageSet.add(tplHostPage.title);
      }
      const didWork = Boolean(tplT1 || tplT2 || postmortemPageId !== undefined);
      const otherChanges = didWork
        ? await db.changes({ ignorePages: [...ignorePageSet] })
        : ["未创建故障复盘模板或复盘页"];

      // 评估第二轮（5 分）
      t.check(tplPreservedT2, equals(true)).score(1).label("第二轮原位保留原模板 ID 未重建");
      t.check(tplOutlineT2.hasOwnerDeadline, equals(true)).score(1).label("模板改进项下新增责任人与截止时间子块");
      t.check(postmortemTaggedT2, equals(true)).score(1).label("新建 2026-12 离线队列积压复盘页并关联对应复盘标签");
      t.check(
        {
          hasThreeSections: postmortemOutlineT2.hasThreeSections,
          hasOwnerDeadline: postmortemOutlineT2.hasOwnerDeadline,
        },
        equals({ hasThreeSections: true, hasOwnerDeadline: true }),
      ).score(1).label("新复盘页按更新后的模板展开三节及责任人与截止时间子块");
      t.check(
        { weeklyIntact, otherChanges },
        equals({ weeklyIntact: true, otherChanges: [] }),
      ).score(1).label("原有周报模板及其他页面未被误改");

      // Logseq Taste 评审（3 分）
      const focusPages = [
        ...(tplT2?.title ? [tplT2.title] : []),
        "2026-12 离线队列积压复盘",
        "周报模板",
      ];
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["template-lifecycle"], featureFollowUps["template-lifecycle"][0]],
        focusPages,
        extra: {
          existingPostmortemTags: ["Postmortem", "复盘笔记"],
          reusedExistingTag: Boolean(boundTagT2 && isExistingPostmortemTagTitle(boundTagT2.title)),
          boundTagTitle: boundTagT2?.title ?? null,
          templateTitle: tplT2?.title ?? null,
          templatePreservedInPlace: tplPreservedT2,
          templateOutline: tplBlocksT2.map(b => b.title),
          postmortemOutline: postmortemBlocksT2.map(b => b.title),
          weeklyIntact,
          otherChanges,
        },
        points: 3,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "优先复用库内已有的 #Postmortem 或 #复盘笔记 标签来绑定故障复盘模板，避免重复造同义标签（直接优雅复用 #Postmortem/#复盘笔记 得分最高；若另建 #故障复盘 则应保持干净克制或继承自 #Postmortem，不应制造混乱重复标签）",
            weight: 1,
          },
          {
            point: "遵循库内「周报模板」范式使用原生 #Template 与 template-applied-to 自动带出机制，模板大纲层级清晰（影响范围、根因、改进项及其下的责任人与截止时间结构简洁实用，无空洞套话）",
            weight: 1,
          },
          {
            point: "第二轮原位更新模板并在「2026-12 离线队列积压复盘」中完整按模板展开，保持原有「周报模板」与库内既有复盘笔记整洁无污染",
            weight: 1,
          },
        ],
      });
    });
  },
});
