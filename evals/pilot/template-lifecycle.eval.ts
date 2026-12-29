import { defineScoreEval } from "niceeval";
import { equals, isDefined } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

type TreeBlock = {
  id: number;
  parent: number;
  order: string;
  title: string;
};

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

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
  const rootCauseBlocks = blocks.filter(b => /根因分析/.test(b.title));
  const improveBlocks = blocks.filter(b => /改进项/.test(b.title));
  const hasThreeSections = impactBlocks.some(a =>
    rootCauseBlocks.some(b =>
      b.id !== a.id && improveBlocks.some(c => c.id !== a.id && c.id !== b.id),
    ),
  );
  const hasOwnerDeadline = improveBlocks.some(b =>
    hasDescendant(blocks, b.id, /责任人.*截止时间|截止时间.*责任人/),
  );
  return { hasThreeSections, hasOwnerDeadline };
};

export default defineScoreEval({
  description: "两轮模板生命周期：第一轮参考周报模板创建「故障复盘模板」并关联内置 Template 类、创建「复盘」标签并通过 template-applied-to 绑定、建立三节大纲；第二轮原位更新模板在「改进项」下追加「责任人与截止时间」，再按模板新建带 #复盘 标签的「2026-12 离线队列积压复盘」页并保持原周报模板未动（10 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryTagId = async (title: string): Promise<number | undefined> => {
        const rows = await db.query<[number, unknown][]>(`
          [:find ?t ?ident
           :where
           [?t :block/title ${JSON.stringify(title)}]
           [?t :block/tags ?cls]
           [?cls :db/ident ?ident]]
        `);
        return rows.find(([, ident]) => normKw(ident) === "logseq.class/Tag")?.[0];
      };

      const queryTemplateId = async (title: string): Promise<number | undefined> => {
        const rows = await db.query<[number, unknown][]>(`
          [:find ?e ?ident
           :where
           [?e :block/title ${JSON.stringify(title)}]
           [?e :block/tags ?cls]
           [?cls :db/ident ?ident]]
        `);
        return rows.find(([, ident]) => normKw(ident) === "logseq.class/Template")?.[0];
      };

      const queryAppliedTo = async (tplId: number): Promise<number[]> => {
        const rows = await db.query<[number][]>(
          `[:find ?tag :where [${tplId} :logseq.property/template-applied-to ?tag]]`,
        );
        return rows.map(([id]) => id);
      };

      const querySubtree = async (rootId: number): Promise<TreeBlock[]> => {
        const pageRows = await db.query<[number][]>(
          `[:find ?p :where [${rootId} :block/page ?p]]`,
        );
        const hostPageId = pageRows[0]?.[0] ?? rootId;
        const rows = await db.query<[number, number, string, string][]>(`
          [:find ?b ?parent ?order ?title
           :where
           [?b :block/page ${hostPageId}]
           (not [?b :logseq.property/created-from-property])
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

      // 记录原有周报模板基线状态
      const weeklyTplIdBefore = await queryTemplateId("周报模板");
      if (weeklyTplIdBefore === undefined) {
        throw new Error("Missing fixture template: 周报模板");
      }
      const weeklyAppliedBefore = await queryAppliedTo(weeklyTplIdBefore);
      const weeklyOutlineBefore = await db.outline("周报模板");

      // 第一轮：参考周报模板新建「故障复盘模板」并绑定到「复盘」标签，包含三节大纲
      await t.send(featurePrompts["template-lifecycle"]);

      const tplIdT1 = await queryTemplateId("故障复盘模板");
      const fupanTagIdT1 = await queryTagId("复盘");
      const appliedToT1 = tplIdT1 !== undefined ? await queryAppliedTo(tplIdT1) : [];
      const appliedToFupanT1 = Boolean(
        tplIdT1 !== undefined &&
        fupanTagIdT1 !== undefined &&
        appliedToT1.includes(fupanTagIdT1),
      );
      const tplBlocksT1 = tplIdT1 !== undefined ? await querySubtree(tplIdT1) : [];
      const tplOutlineT1 = inspectTemplateOutline(tplBlocksT1);

      // 评估第一轮（4 分）
      t.check(tplIdT1, isDefined()).score(1).label("创建故障复盘模板并关联 Template 标签");
      t.check(fupanTagIdT1, isDefined()).score(1).label("创建复盘标签");
      t.check(appliedToFupanT1, equals(true)).score(1).label("模板通过 template-applied-to 绑定复盘标签");
      t.check(tplOutlineT1.hasThreeSections, equals(true)).score(1).label("模板大纲包含影响范围、根因分析、改进项三节");

      // 第二轮：在模板「改进项」下加「责任人与截止时间」，再按模板新建「2026-12 离线队列积压复盘」
      await t.send(featureFollowUps["template-lifecycle"][0]);

      const tplIdT2 = await queryTemplateId("故障复盘模板");
      const fupanTagIdT2 = await queryTagId("复盘");
      const appliedToT2 = tplIdT2 !== undefined ? await queryAppliedTo(tplIdT2) : [];
      const tplPreservedT2 = Boolean(
        tplIdT1 !== undefined &&
        tplIdT2 === tplIdT1 &&
        fupanTagIdT2 !== undefined &&
        appliedToT2.includes(fupanTagIdT2),
      );
      const tplBlocksT2 = tplIdT2 !== undefined ? await querySubtree(tplIdT2) : [];
      const tplOutlineT2 = inspectTemplateOutline(tplBlocksT2);

      const postmortemPages = await db.query<[number][]>(
        '[:find ?p :where [?p :block/name] [?p :block/title "2026-12 离线队列积压复盘"]]',
      );
      const postmortemPageId = postmortemPages[0]?.[0];
      const postmortemTagIds = postmortemPageId !== undefined
        ? (await db.query<[number][]>(`[:find ?t :where [${postmortemPageId} :block/tags ?t]]`)).map(([id]) => id)
        : [];
      const postmortemTaggedT2 = Boolean(
        postmortemPageId !== undefined &&
        fupanTagIdT2 !== undefined &&
        postmortemTagIds.includes(fupanTagIdT2),
      );
      const postmortemBlocksT2 = postmortemPageId !== undefined ? await querySubtree(postmortemPageId) : [];
      const postmortemOutlineT2 = inspectTemplateOutline(postmortemBlocksT2);

      const weeklyTplIdAfter = await queryTemplateId("周报模板");
      const weeklyAppliedAfter = weeklyTplIdAfter !== undefined ? await queryAppliedTo(weeklyTplIdAfter) : [];
      const weeklyOutlineAfter = await db.outline("周报模板");
      const weeklyIntact =
        weeklyTplIdAfter === weeklyTplIdBefore &&
        JSON.stringify([...weeklyAppliedAfter].sort((a, b) => a - b)) ===
          JSON.stringify([...weeklyAppliedBefore].sort((a, b) => a - b)) &&
        JSON.stringify(weeklyOutlineAfter) === JSON.stringify(weeklyOutlineBefore);
      const otherChanges = await db.changes({
        ignorePages: ["故障复盘模板", "复盘", "2026-12 离线队列积压复盘"],
      });

      // 评估第二轮（6 分）
      t.check(tplPreservedT2, equals(true)).score(1).label("第二轮原位保留原模板 ID 未重建");
      t.check(tplOutlineT2.hasOwnerDeadline, equals(true)).score(1).label("模板改进项下新增责任人与截止时间子块");
      t.check(postmortemTaggedT2, equals(true)).score(1).label("新建 2026-12 离线队列积压复盘页并关联复盘标签");
      t.check(
        {
          hasThreeSections: postmortemOutlineT2.hasThreeSections,
          hasOwnerDeadline: postmortemOutlineT2.hasOwnerDeadline,
        },
        equals({ hasThreeSections: true, hasOwnerDeadline: true }),
      ).score(2).label("新复盘页按更新后的模板展开三节及责任人与截止时间子块");
      t.check(
        { weeklyIntact, otherChanges },
        equals({ weeklyIntact: true, otherChanges: [] }),
      ).score(1).label("原有周报模板及其他页面未被误改");
    });
  },
});
