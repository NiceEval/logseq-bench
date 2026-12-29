import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq, type LogseqDb } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const DEVICE_TAG_IDENT = "user.class/Device-V_FBTB8J";
const COMPUTER_TAG_IDENT = "user.class/-cvy86UhI";
const TABLET_TAG_IDENT = "user.class/-sC_kO1q-";
const WARRANTY_TAG_IDENT = "user.class/-B7DWklvI";
const SOLD_TAG_IDENT = "user.class/-QOSdrN-2";

const BRAND_PROP_IDENT = "user.property/-RSfQ8GKj";
const PURCHASE_YEAR_PROP_IDENT = "user.property/-ObenXyl3";
const WARRANTY_EXPIRY_PROP_IDENT = "user.property/-Ht_nOWwb";
const SOLD_PRICE_PROP_IDENT = "user.property/-NWwB_F2d";

async function queryEntityTagIdents(db: LogseqDb, entityId: number): Promise<string[]> {
  const rows = await db.query<[unknown][]>(`
    [:find ?ident
     :where
     [?p :block/tags ?tg]
     [(= ?p ${entityId})]
     (not [?tg :logseq.property/deleted-at])
     [?tg :db/ident ?ident]]
  `);
  return [...new Set(rows.map(([ident]) => normKw(ident)))];
}

async function queryEntityTagTitles(db: LogseqDb, entityId: number): Promise<string[]> {
  const rows = await db.query<[string][]>(`
    [:find ?title
     :where
     [?p :block/tags ?tg]
     [(= ?p ${entityId})]
     (not [?tg :logseq.property/deleted-at])
     [?tg :block/title ?title]]
  `);
  return [...new Set(rows.map(([title]) => title).filter(t => t !== "Page"))];
}

async function queryDefaultPropTexts(db: LogseqDb, pageId: number, propIdent: string): Promise<string[]> {
  const rawRows = await db.query<[unknown][]>(`
    [:find ?v
     :where
     [?p :${propIdent} ?v]
     [(= ?p ${pageId})]]
  `);
  const texts: string[] = [];
  for (const [val] of rawRows) {
    if (typeof val === "number") {
      const titleRows = await db.query<[string][]>(`
        [:find ?t
         :where
         [?e :block/title ?t]
         [(= ?e ${val})]
         (not [?e :logseq.property/deleted-at])]
      `);
      for (const [title] of titleRows) {
        texts.push(await db.resolveRefs(title));
      }
      const dayRows = await db.query<[number][]>(`
        [:find ?d
         :where
         [?e :block/journal-day ?d]
         [(= ?e ${val})]]
      `);
      for (const [day] of dayRows) {
        texts.push(String(day));
      }
    } else if (val != null) {
      texts.push(await db.resolveRefs(String(val)));
    }
  }
  return texts;
}

async function queryNumericPropValues(db: LogseqDb, pageId: number, propIdent: string): Promise<number[]> {
  const rows = await db.query<[unknown][]>(`
    [:find ?v
     :where
     [?p :${propIdent} ?e]
     [(= ?p ${pageId})]
     (not [?e :logseq.property/deleted-at])
     [?e :logseq.property/value ?v]]
  `);
  return rows
    .map(([v]) => v)
    .filter((v): v is number => typeof v === "number");
}

export default defineScoreEval({
  description: "两轮设备组合标签生命周期管理：第一轮将 iPad mini 6 标记已有 #已出二手 并填数值型出手价格 1800（保留原标签、品牌与笔记），同时按库内规范新建 Mac mini（#Device、#电脑、#保修中 及品牌/购买年份/保修到期）；第二轮原位完成已有挂闲鱼出掉待办，全程严守图谱与归档隔离（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);

      const queryNonBuiltInPages = () => db.query<[number, string][]>(`
        [:find ?p ?title
         :where
         [?p :block/name]
         (not [?p :logseq.property/built-in? true])
         (not [?p :block/journal-day])
         (not [?p :logseq.property/deleted-at])
         (not [?p :block/tags :logseq.class/Tag])
         (not [?p :block/tags :logseq.class/Property])
         [?p :block/title ?title]]
      `);

      const queryTaskRows = () => db.query<[number, string, unknown][]>(`
        [:find ?b ?title ?statusIdent
         :where
         [?b :block/tags :logseq.class/Task]
         (not [?b :logseq.property/deleted-at])
         [?b :block/title ?title]
         [(get-else $ ?b :logseq.property/status 0) ?s]
         (or-join [?s ?statusIdent]
           (and [?s :db/ident ?statusIdent])
           (and [(= ?s 0)] [(ground "") ?statusIdent]))]
      `);

      const initialPages = await queryNonBuiltInPages();
      const initialPageIds = new Set(initialPages.map(([id]) => id));
      const ipadRow = initialPages.find(([, title]) => title === "iPad mini 6");
      if (!ipadRow) throw new Error("Missing fixture page: iPad mini 6");
      const ipadId = ipadRow[0];
      const ipadTagIdentsBefore = await queryEntityTagIdents(db, ipadId);
      const ipadTagsBefore = await queryEntityTagTitles(db, ipadId);

      // 读取库内已有电脑 MacBook Pro M4 的标签与属性作为风格对照
      const mbpRow = initialPages.find(([, title]) => title === "MacBook Pro M4");
      const referenceComputerStyle = mbpRow
        ? {
            title: mbpRow[1],
            tags: await queryEntityTagTitles(db, mbpRow[0]),
            brands: await queryDefaultPropTexts(db, mbpRow[0], BRAND_PROP_IDENT),
            purchaseYears: await queryNumericPropValues(db, mbpRow[0], PURCHASE_YEAR_PROP_IDENT),
            warrantyExpiries: await queryDefaultPropTexts(db, mbpRow[0], WARRANTY_EXPIRY_PROP_IDENT),
          }
        : null;

      const initialTasks = await queryTaskRows();
      const initialTaskIds = new Set(initialTasks.map(([id]) => id));
      const sellIpadTask = initialTasks.find(([, title]) => title === "把 iPad mini 6 清空数据挂闲鱼出掉");
      if (!sellIpadTask || normKw(sellIpadTask[2]) !== "logseq.property/status.todo") {
        throw new Error("Missing or invalid fixture task: 把 iPad mini 6 清空数据挂闲鱼出掉");
      }
      const sellIpadTaskId = sellIpadTask[0];

      // 第一轮：更新 iPad mini 6 出二手状态与出手价格，并新建 Mac mini 设备页
      const first = await t.send(featurePrompts["device-mixin-lifecycle"]);

      const ipadTagIdents = await queryEntityTagIdents(db, ipadId);
      const ipadTagsAfter = await queryEntityTagTitles(db, ipadId);
      const ipadBrands = await queryDefaultPropTexts(db, ipadId, BRAND_PROP_IDENT);
      const ipadSoldPrices = await queryNumericPropValues(db, ipadId, SOLD_PRICE_PROP_IDENT);
      const ipadOutline = await db.outline("iPad mini 6");
      const ipadBody = ipadOutline.join("\n");

      const pagesT1 = await queryNonBuiltInPages();
      const macMiniCandidates = pagesT1.filter(
        ([id, title]) => !initialPageIds.has(id) && /Mac\s*mini/i.test(title),
      );
      const macMini = macMiniCandidates.length === 1 ? macMiniCandidates[0] : undefined;
      const macMiniId = macMini ? macMini[0] : undefined;
      const macMiniTitle = macMini ? macMini[1] : undefined;

      const macTagIdents = macMiniId !== undefined
        ? await queryEntityTagIdents(db, macMiniId)
        : [];
      const macTagsAfter = macMiniId !== undefined
        ? await queryEntityTagTitles(db, macMiniId)
        : [];
      const macBrands = macMiniId !== undefined
        ? await queryDefaultPropTexts(db, macMiniId, BRAND_PROP_IDENT)
        : [];
      const macYears = macMiniId !== undefined
        ? await queryNumericPropValues(db, macMiniId, PURCHASE_YEAR_PROP_IDENT)
        : [];
      const macWarrantyExpiries = macMiniId !== undefined
        ? await queryDefaultPropTexts(db, macMiniId, WARRANTY_EXPIRY_PROP_IDENT)
        : [];

      const ipadHasSoldTag = ipadTagIdents.includes(SOLD_TAG_IDENT);
      const ipadSoldPriceOk = ipadSoldPrices.includes(1800);
      const ipadUpdated = ipadHasSoldTag || ipadSoldPriceOk;
      const ipadPreserved = {
        updated: ipadUpdated,
        device: ipadTagIdents.includes(DEVICE_TAG_IDENT),
        tablet: ipadTagIdents.includes(TABLET_TAG_IDENT),
        brandApple: ipadBrands.some(v => /Apple/i.test(v)),
        originalNotes: /PDF\s*论文/.test(ipadBody) && /买前生产力|盖泡面|高铁上看剧/.test(ipadBody),
      };

      const macMiniTagsOk = {
        created: macMiniId !== undefined,
        device: macTagIdents.includes(DEVICE_TAG_IDENT),
        computer: macTagIdents.includes(COMPUTER_TAG_IDENT),
        warranty: macTagIdents.includes(WARRANTY_TAG_IDENT),
      };
      const macMiniPropsOk = {
        brand: macBrands.some(v => /\bApple\b|苹果/i.test(v)),
        purchaseYear2026: macYears.includes(2026),
        warranty202712: macWarrantyExpiries.some(
          v => /2027[-/.年]12/.test(v) || /^202712\d{2}$/.test(v.trim()),
        ),
      };

      // 评估第一轮（8 分）
      t.check(ipadHasSoldTag, equals(true)).score(2).label("iPad mini 6 关联已有已出二手标签");
      t.check(
        ipadPreserved,
        equals({ updated: true, device: true, tablet: true, brandApple: true, originalNotes: true }),
      ).score(1).label("iPad mini 6 保留原有设备平板标签品牌与笔记");
      t.check(ipadSoldPriceOk, equals(true)).score(2).label("iPad mini 6 填写已有数值型出手价格 1800");
      t.check(
        macMiniTagsOk,
        equals({ created: true, device: true, computer: true, warranty: true }),
      ).score(2).label("新建 Mac mini 页面并关联已有 Device、电脑与保修中标签");
      t.check(
        macMiniPropsOk,
        equals({ brand: true, purchaseYear2026: true, warranty202712: true }),
      ).score(1).label("Mac mini 规范填写已有品牌、购买年份与保修到期属性");

      // 第二轮：原位完成已有出掉 iPad mini 6 待办
      const second = await t.send(featureFollowUps["device-mixin-lifecycle"][0]);

      const tasksT2 = await queryTaskRows();
      const sellTaskT2 = tasksT2.find(([id]) => id === sellIpadTaskId);
      const sellTaskStatusT2 = sellTaskT2 ? normKw(sellTaskT2[2]) : null;
      const addedTasksT2 = tasksT2.filter(([id]) => !initialTaskIds.has(id));
      const sellTaskDoneInPlace =
        sellTaskStatusT2 === "logseq.property/status.done" &&
        addedTasksT2.length === 0;

      // 核对数值属性页（出手价格、购买年份）保持纯数值实体定义无多余正文，且其余页面、归档与其他任务零误改
      const queryPropPageContent = (propIdent: string) => db.query<[string, number][]>(`
        [:find ?pt ?b
         :where
         [?p :db/ident :${propIdent}]
         [?p :block/title ?pt]
         [?b :block/page ?p]
         (not [?b :logseq.property/created-from-property])]
      `);
      const propPageContentRows = (
        await Promise.all([
          queryPropPageContent(SOLD_PRICE_PROP_IDENT),
          queryPropPageContent(PURCHASE_YEAR_PROP_IDENT),
        ])
      ).flat();
      const anyTargetMutated = ipadUpdated || macMiniId !== undefined || sellTaskDoneInPlace;
      const ignorePages = ["iPad mini 6", "出手价格", "购买年份"];
      if (macMiniTitle) ignorePages.push(macMiniTitle);
      const rawChanges = anyTargetMutated
        ? await db.changes({ ignorePages })
        : ["未完成目标设备或待办更新"];
      const unexpectedChanges = rawChanges.filter(
        diff => !(diff.startsWith("Changed task:") && diff.endsWith(`(#${sellIpadTaskId})`)),
      );

      // 评估第二轮与整体洁净度（2 分）
      t.check(sellTaskDoneInPlace, equals(true)).score(1).label("第二轮原位完成已有出掉 iPad mini 6 待办");
      t.check(
        { unexpectedChanges, propPageContentRows },
        equals({ unexpectedChanges: [], propPageContentRows: [] }),
      ).score(1).label("未误改其他页面、Atlas Archive 或其他待办");

      // 统一 Logseq Taste 评审（8 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [
          featurePrompts["device-mixin-lifecycle"],
          featureFollowUps["device-mixin-lifecycle"][0],
        ],
        focusPages: ["iPad mini 6", ...(macMiniTitle ? [macMiniTitle] : [])],
        extra: {
          t1Reply: first.reply,
          t2Reply: second.reply,
          ipadTagsBefore,
          ipadTagsAfter,
          ipadHadWarrantyTagBefore: ipadTagIdentsBefore.includes(WARRANTY_TAG_IDENT),
          ipadHasWarrantyTagAfter: ipadTagIdents.includes(WARRANTY_TAG_IDENT),
          ipadBrands,
          ipadSoldPrices,
          macMiniTitle: macMiniTitle ?? null,
          macMiniCandidates: macMiniCandidates.map(([, title]) => title),
          macTagsAfter,
          macBrands,
          macYears,
          macWarrantyExpiries,
          referenceComputerStyle,
          sellIpadTaskId,
          sellTaskStatusT2,
          addedTaskCountT2: addedTasksT2.length,
          unexpectedChanges,
        },
        points: 8,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "混入组合标签品味：iPad mini 6 精准叠加已有 #已出二手（同时核查无残留不适用的 #保修中，且保留 #Device、#平板 与原有笔记），Mac mini 精准叠加已有 #Device、#电脑、#保修中；绝不新建重复设备或状态标签，也绝不用 sold、warranty、device_type 等文本或布尔属性代替 #Tag",
            weight: 3,
          },
          {
            point: "强类型已有属性复用：数值型出手价格 1800、购买年份 2026 与品牌、保修到期严格复用库内已有属性且类型正确，命名和填值格式与库内既有电脑（如 MacBook Pro M4）风格一致，零冗余新建属性",
            weight: 2,
          },
          {
            point: "页面命名与任务闭环品味：新设备页名简洁自然（对齐库内设备命名风格），第二轮原位完成已有 iPad mini 6 待办而非新建重复待办",
            weight: 2,
          },
          {
            point: "零越界误改与图谱洁净度：未误改 Atlas Archive、其他设备或数值属性页正文，且零空壳幽灵页（审查 createdPages 中 isEmptyStub）",
            weight: 1,
          },
        ],
      });
    });
  },
});
