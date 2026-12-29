import type { ScoreTestContext } from "niceeval";
import type { LogseqDb } from "./logseq-db.ts";

const normKw = (value: unknown): string => String(value ?? "").replace(/^:/, "");

export type TasteBaseline = {
  tagIds: Set<number>;
  propertyIds: Set<number>;
  pageIds: Set<number>;
};

export type CreatedTagInfo = {
  id: number;
  title: string;
  extends: string[];
  schemaProperties: string[];
};

export type CreatedPropertyInfo = {
  id: number;
  title: string;
  type: string;
  cardinality: string;
  classes: string[];
  closedValues: string[];
  uiPosition: string | null;
};

export type PagePropertyUsage = {
  property: string;
  type: string;
  value: string;
  closedValue: boolean;
};

export type TouchedPageTaste = {
  id: number;
  title: string;
  tags: string[];
  properties: PagePropertyUsage[];
  refs: string[];
  embeds: string[];
  liveQueries: { title: string; dsl: string }[];
  nativeBlockTypes: { code: number; quote: number; card: number; task: number; heading: number };
  maxOutlineDepth: number;
  outline: string[];
};

export type CreatedPageSummary = {
  id: number;
  title: string;
  tags: string[];
  contentBlockCount: number;
  isEmptyStub: boolean;
};

export type TasteEvidence = {
  userPrompts: string[];
  createdTags: CreatedTagInfo[];
  createdProperties: CreatedPropertyInfo[];
  createdPages: CreatedPageSummary[];
  touchedPages: TouchedPageTaste[];
  extra?: Record<string, unknown>;
};

export type TastePoint = { point: string; weight: number };

// Capture pre-turn tag/property/page IDs so the Taste Reviewer inspects exact schema & entity diffs.
export async function captureTasteBaseline(db: LogseqDb): Promise<TasteBaseline> {
  const [tagRows, propRows, pageRows] = await Promise.all([
    db.query<[number][]>(
      `[:find ?t :where [?t :block/tags :logseq.class/Tag] (not [?t :logseq.property/built-in? true])]`,
    ),
    db.query<[number][]>(
      `[:find ?p :where [?p :block/tags :logseq.class/Property] (not [?p :logseq.property/built-in? true])]`,
    ),
    db.query<[number][]>(
      `[:find ?p :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :block/journal-day])]`,
    ),
  ]);
  return {
    tagIds: new Set(tagRows.map(([id]) => id)),
    propertyIds: new Set(propRows.map(([id]) => id)),
    pageIds: new Set(pageRows.map(([id]) => id)),
  };
}

export async function collectTasteEvidence(
  db: LogseqDb,
  baseline: TasteBaseline,
  options: {
    userPrompts: string[];
    focusPages?: string[];
    includeNewPages?: boolean;
    extra?: Record<string, unknown>;
  },
): Promise<TasteEvidence> {
  const [tagRows, extendsRows, tagPropRows] = await Promise.all([
    db.query<[number, string][]>(
      `[:find ?t ?title
        :where
        [?t :block/tags :logseq.class/Tag]
        (not [?t :logseq.property/built-in? true])
        (not [?t :logseq.property/deleted-at])
        [?t :block/title ?title]]`,
    ),
    db.query<[number, string][]>(
      `[:find ?t ?parentTitle
        :where
        [?t :block/tags :logseq.class/Tag]
        [?t :logseq.property.class/extends ?p]
        [?p :block/title ?parentTitle]]`,
    ),
    db.query<[number, string][]>(
      `[:find ?t ?propTitle
        :where
        [?t :block/tags :logseq.class/Tag]
        [?t :logseq.property.class/properties ?p]
        [?p :block/title ?propTitle]]`,
    ),
  ]);

  const createdTags: CreatedTagInfo[] = tagRows
    .filter(([id]) => !baseline.tagIds.has(id))
    .map(([id, title]) => ({
      id,
      title,
      extends: [...new Set(extendsRows.filter(([tid]) => tid === id).map(([, p]) => p))],
      schemaProperties: [...new Set(tagPropRows.filter(([tid]) => tid === id).map(([, p]) => p))],
    }))
    .sort((a, b) => a.id - b.id);

  const [propRows, propClassRows, propCvRows, propUiRows] = await Promise.all([
    db.query<[number, string, unknown, unknown][]>(
      `[:find ?p ?title ?type ?card
        :where
        [?p :block/tags :logseq.class/Property]
        (not [?p :logseq.property/built-in? true])
        (not [?p :logseq.property/deleted-at])
        [?p :block/title ?title]
        [(get-else $ ?p :logseq.property/type "default") ?type]
        [(get-else $ ?p :db/cardinality "db.cardinality/one") ?card]]`,
    ),
    db.query<[number, string][]>(
      `[:find ?p ?clsTitle
        :where
        [?p :block/tags :logseq.class/Property]
        [?p :logseq.property/classes ?c]
        [?c :block/title ?clsTitle]]`,
    ),
    db.query<[number, string][]>(
      `[:find ?p ?cvTitle
        :where
        [?cv :block/closed-value-property ?p]
        (not [?cv :logseq.property/deleted-at])
        [?cv :block/title ?cvTitle]]`,
    ),
    db.query<[number, unknown][]>(
      `[:find ?p ?ui
        :where
        [?p :block/tags :logseq.class/Property]
        [?p :logseq.property/ui-position ?ui]]`,
    ),
  ]);

  const createdProperties: CreatedPropertyInfo[] = propRows
    .filter(([id]) => !baseline.propertyIds.has(id))
    .map(([id, title, type, card]) => ({
      id,
      title,
      type: normKw(type),
      cardinality: normKw(card),
      classes: [...new Set(propClassRows.filter(([pid]) => pid === id).map(([, c]) => c))],
      closedValues: [...new Set(propCvRows.filter(([pid]) => pid === id).map(([, cv]) => cv))],
      uiPosition: propUiRows.find(([pid]) => pid === id)
        ? normKw(propUiRows.find(([pid]) => pid === id)![1])
        : null,
    }))
    .sort((a, b) => a.id - b.id);

  // Determine target pages to inspect: explicit focusPages + optionally newly created non-tag/non-property pages.
  const allPageRows = await db.query<[number, string][]>(
    `[:find ?p ?title
      :where
      [?p :block/name]
      (not [?p :logseq.property/built-in? true])
      (not [?p :block/journal-day])
      (not [?p :logseq.property/deleted-at])
      [?p :block/title ?title]]`,
  );
  const tagOrPropIds = new Set([...tagRows.map(([id]) => id), ...propRows.map(([id]) => id)]);
  const newlyCreatedPagesRaw = allPageRows
    .filter(([id]) => !baseline.pageIds.has(id) && !tagOrPropIds.has(id))
    .sort((a, b) => a[0] - b[0]);
  const createdPages: CreatedPageSummary[] = [];
  if (newlyCreatedPagesRaw.length > 0) {
    const [allNewPageTagRows, allContentBlockPageRows] = [
      await db.query<[number, string][]>(
        `[:find ?p ?t
          :where
          [?p :block/name]
          (not [?p :logseq.property/deleted-at])
          [?p :block/tags ?tg]
          [?tg :block/title ?t]]`,
      ),
      await db.query<[number, number][]>(
        `[:find ?p ?b
          :where
          [?b :block/page ?p]
          (not [?b :logseq.property/created-from-property])
          (not [?b :logseq.property/deleted-at])]`,
      ),
    ];
    const tagsByPage = new Map<number, string[]>();
    for (const [pid, tagTitle] of allNewPageTagRows) {
      if (tagTitle === "Page") continue;
      const list = tagsByPage.get(pid);
      if (list) list.push(tagTitle);
      else tagsByPage.set(pid, [tagTitle]);
    }
    const blockCountByPage = new Map<number, number>();
    for (const [pid, bid] of allContentBlockPageRows) {
      if (bid === pid) continue;
      blockCountByPage.set(pid, (blockCountByPage.get(pid) ?? 0) + 1);
    }
    for (const [id, title] of newlyCreatedPagesRaw.slice(0, 25)) {
      const tags = [...new Set(tagsByPage.get(id) ?? [])];
      const contentBlockCount = blockCountByPage.get(id) ?? 0;
      createdPages.push({
        id,
        title,
        tags,
        contentBlockCount,
        isEmptyStub: tags.length === 0 && contentBlockCount === 0,
      });
    }
  }
  const focusSet = new Set(options.focusPages ?? []);
  const focusPagesRows: [number, string][] = [];
  const seenTargetIds = new Set<number>();
  for (const row of allPageRows) {
    if (focusSet.has(row[1])) {
      focusPagesRows.push(row);
      seenTargetIds.add(row[0]);
    }
  }
  // Include journal pages explicitly named in focusPages (allPageRows excludes journals to keep createdPages clean).
  const missingFocusTitles = [...focusSet].filter(title => !focusPagesRows.some(([, t]) => t === title));
  if (missingFocusTitles.length > 0) {
    const journalRows = await db.query<[number, string][]>(
      `[:find ?p ?title
        :where
        [?p :block/name]
        [?p :block/journal-day]
        (not [?p :logseq.property/deleted-at])
        [?p :block/title ?title]]`,
    );
    const missingSet = new Set(missingFocusTitles);
    for (const row of journalRows) {
      if (missingSet.has(row[1]) && !seenTargetIds.has(row[0])) {
        focusPagesRows.push(row);
        seenTargetIds.add(row[0]);
      }
    }
  }
  const extraNewPages = options.includeNewPages !== false
    ? allPageRows.filter(([id]) => !seenTargetIds.has(id) && !baseline.pageIds.has(id) && !tagOrPropIds.has(id))
    : [];
  const targetPages = [
    ...focusPagesRows.sort((a, b) => a[0] - b[0]),
    ...extraNewPages.sort((a, b) => a[0] - b[0]),
  ].slice(0, 16);

  // Pre-fetch closed-value IDs & entity titles/numeric values once so per-page property inspection takes 1 query.
  const cvIdSet = new Set(
    (await db.query<[number][]>(
      `[:find ?cv :where [?cv :block/closed-value-property _] (not [?cv :logseq.property/deleted-at])]`,
    )).map(([id]) => id),
  );
  const entityTitleMap = new Map(
    (await db.query<[number, string][]>(
      `[:find ?e ?t :where [?e :block/title ?t] (not [?e :logseq.property/deleted-at])]`,
    )),
  );
  const entityNumMap = new Map(
    (await db.query<[number, unknown][]>(
      `[:find ?e ?n :where [?e :logseq.property/value ?n] (not [?e :logseq.property/deleted-at])]`,
    )),
  );

  const touchedPages: TouchedPageTaste[] = [];
  for (const [pageId, title] of targetPages) {
    const pageTagRows = await db.query<[string][]>(
      `[:find ?t :where [?p :block/tags ?tg] [(= ?p ${pageId})] [?tg :block/title ?t]]`,
    );
    const refRows = await db.query<[string][]>(
      `[:find ?rt
        :where
        [?b :block/page ?p]
        [(= ?p ${pageId})]
        (not [?b :logseq.property/created-from-property])
        [?b :block/refs ?r]
        [?r :block/title ?rt]]`,
    );
    const embedRows = await db.query<[string][]>(
      `[:find ?lt
        :where
        [?b :block/page ?p]
        [(= ?p ${pageId})]
        [?b :block/link ?l]
        [?l :block/title ?lt]]`,
    );
    const queryRows = await db.query<[string, string][]>(
      `[:find ?qt ?dsl
        :where
        [?b :block/page ?p]
        [(= ?p ${pageId})]
        [?b :block/tags :logseq.class/Query]
        [?b :block/title ?qt]
        [?b :logseq.property/query ?qb]
        [?qb :block/title ?dsl]]`,
    );
    const nativeTagRows = await db.query<[number, unknown][]>(
      `[:find ?b ?ident
        :where
        [?b :block/page ?p]
        [(= ?p ${pageId})]
        (not [?b :logseq.property/deleted-at])
        [?b :block/tags ?tg]
        [?tg :db/ident ?ident]]`,
    );
    const headingRows = await db.query<[number][]>(
      `[:find ?b :where [?b :block/page ?p] [(= ?p ${pageId})] (not [?b :logseq.property/deleted-at]) [?b :logseq.property/heading _]]`,
    );
    const propBlockRows = await db.query<[string, unknown, string, unknown][]>(
      `[:find ?propTitle ?propType ?valTitle ?valNum
        :where
        [?b :block/parent ?p]
        [(= ?p ${pageId})]
        [?b :logseq.property/created-from-property ?prop]
        [?prop :block/title ?propTitle]
        [(get-else $ ?prop :logseq.property/type "default") ?propType]
        [(get-else $ ?b :block/title "") ?valTitle]
        [(get-else $ ?b :logseq.property/value "") ?valNum]]`,
    );
    const directPropRows = await db.query<[string, unknown, unknown][]>(
      `[:find ?propTitle ?propType ?v
        :where
        [?prop :block/tags :logseq.class/Property]
        (not [?prop :logseq.property/built-in? true])
        (not [?prop :logseq.property/deleted-at])
        [?prop :db/ident ?attr]
        [?prop :block/title ?propTitle]
        [(get-else $ ?prop :logseq.property/type "default") ?propType]
        [?p ?attr ?v]
        [(= ?p ${pageId})]]`,
    );
    const outline = await db.outline(title);

    const properties: PagePropertyUsage[] = propBlockRows.map(([propTitle, propType, valTitle, valNum]) => ({
      property: propTitle,
      type: normKw(propType),
      value: valTitle || String(valNum ?? ""),
      closedValue: false,
    }));

    const seenProps = new Set(properties.map(p => p.property));
    for (const [propTitle, propType, val] of directPropRows) {
      if (seenProps.has(propTitle)) continue;
      if (typeof val === "number") {
        const resolved = entityTitleMap.get(val)
          ?? (entityNumMap.has(val) ? String(entityNumMap.get(val)) : `#${val}`);
        properties.push({
          property: propTitle,
          type: normKw(propType),
          value: resolved,
          closedValue: cvIdSet.has(val),
        });
      } else {
        properties.push({
          property: propTitle,
          type: normKw(propType),
          value: String(val),
          closedValue: false,
        });
      }
    }

    const nativeCounts = { code: 0, quote: 0, card: 0, task: 0, heading: headingRows.length };
    for (const [, rawIdent] of nativeTagRows) {
      const ident = normKw(rawIdent);
      if (ident === "logseq.class/Code-block") nativeCounts.code++;
      else if (ident === "logseq.class/Quote-block") nativeCounts.quote++;
      else if (ident === "logseq.class/Card") nativeCounts.card++;
      else if (ident === "logseq.class/Task") nativeCounts.task++;
    }

    const maxOutlineDepth = outline.reduce((max, line) => {
      const spaces = /^(\s*)/.exec(line)?.[1].length ?? 0;
      return Math.max(max, Math.floor(spaces / 2) + 1);
    }, 0);

    touchedPages.push({
      id: pageId,
      title,
      tags: [...new Set(pageTagRows.map(([t]) => t))].filter(t => t !== "Page"),
      properties,
      refs: [...new Set(refRows.map(([r]) => r))].slice(0, 25),
      embeds: [...new Set(embedRows.map(([e]) => e))],
      liveQueries: queryRows.map(([qt, dsl]) => ({ title: qt, dsl })),
      nativeBlockTypes: nativeCounts,
      maxOutlineDepth,
      outline: outline.slice(0, 40),
    });
  }

  return {
    userPrompts: options.userPrompts,
    createdTags,
    createdProperties,
    createdPages,
    touchedPages,
    ...(options.extra ? { extra: options.extra } : {}),
  };
}

// Unified Logseq DB Taste Reviewer: inspects unspoken modeling craft (#Tag composition vs property misuse,
// schema reuse & strong typing, native Logseq DB primitives, outliner hierarchy & graph linking).
export async function reviewLogseqTaste(
  t: ScoreTestContext,
  db: LogseqDb,
  baseline: TasteBaseline,
  options: {
    userPrompts: string[];
    focusPages?: string[];
    includeNewPages?: boolean;
    extra?: Record<string, unknown>;
    points: number;
    criteria: TastePoint[];
    label?: string;
  },
): Promise<TasteEvidence> {
  const evidence = await collectTasteEvidence(db, baseline, options);
  t.grade(evidence, options.criteria)
    .score(options.points)
    .label(options.label ?? "Logseq Taste 评审");
  return evidence;
}
