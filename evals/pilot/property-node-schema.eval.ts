import { defineScoreEval } from "niceeval";
import { equals } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const BOOK_CLASS_IDENT = "user.class/Book-p7u4Ap2p";
const PEOPLE_CLASS_IDENT = "user.class/People-J59cT-tV";

export default defineScoreEval({
  description: "两轮标签继承、node 类型属性约束与原位属性改名：第一轮新建继承自 Book 的「技术书」标签、配置仅关联 People 的 node 类型「推荐人」属性并绑定到 Book 或技术书标签、为《数据密集型应用系统设计》打标关联林玫；第二轮将「推荐人」原位改名为「推荐者」并设显示位置为块右侧，同步评审 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);
      // 查出指定标题的未删除标签实体
      const queryTagsByTitle = (title: string) => db.query<[number, unknown][]>(`
        [:find ?t ?ident
         :where
         [?t :block/tags :logseq.class/Tag]
         (not [?t :logseq.property/deleted-at])
         [?t :block/title ${JSON.stringify(title)}]
         [?t :db/ident ?ident]]
      `);
      // 查出指定标题的未删除属性实体及其类型
      const queryPropsByTitle = (title: string) => db.query<[number, unknown, unknown][]>(`
        [:find ?p ?ident ?type
         :where
         [?p :block/tags :logseq.class/Property]
         (not [?p :logseq.property/deleted-at])
         [?p :block/title ${JSON.stringify(title)}]
         [?p :db/ident ?ident]
         [(get-else $ ?p :logseq.property/type :none) ?type]]
      `);
      // 查出指定属性限定的关联标签 ident 列表（:logseq.property/classes）
      const queryPropClasses = (propId: number) => db.query<[unknown][]>(`
        [:find ?clsIdent
         :where
         [?p :logseq.property/classes ?cls]
         [(= ?p ${propId})]
         [?cls :db/ident ?clsIdent]]
      `);
      // 查出指定属性分别绑定到了 Book 还是技术书标签
      const queryPropAttachedTargets = async (propId: number, techTagId?: number) => {
        const rows = await db.query<[number, unknown][]>(`
          [:find ?t ?ident
           :where
           [?t :logseq.property.class/properties ?prop]
           [(= ?prop ${propId})]
           (not [?t :logseq.property/deleted-at])
           [?t :db/ident ?ident]]
        `);
        const attachedToBook = rows.some(([, ident]) => normKw(ident) === BOOK_CLASS_IDENT);
        const attachedToTechBook = techTagId !== undefined && rows.some(([tid]) => tid === techTagId);
        return { attachedToBook, attachedToTechBook };
      };
      // 查出数据密集型应用系统设计页在指定属性上的引用值
      const queryBookPropValues = (propId: number) => db.query<[unknown][]>(`
        [:find ?val
         :where
         [?book :block/title "数据密集型应用系统设计"]
         [?p :db/ident ?propIdent]
         [(= ?p ${propId})]
         [?book ?propIdent ?val]]
      `);

      // 读取林玫页面实体 ID 作为 node 属性值校验锚点
      const linMeiRows = await db.query<[number][]>(`
        [:find ?p
         :where
         [?p :block/name]
         [?p :block/title "林玫"]]
      `);
      const linMeiId = linMeiRows[0] ? linMeiRows[0][0] : undefined;

      // 第一轮：建「技术书」标签继承 Book，配仅关联 People 的「推荐人」属性并绑定到 Book 或技术书，标记书籍与推荐人林玫
      await t.send(featurePrompts["property-node-schema"]);

      const t1TagRows = await queryTagsByTitle("技术书");
      const t1TagId = t1TagRows.length === 1 ? t1TagRows[0][0] : undefined;
      const t1ExtendsRows = t1TagId !== undefined
        ? await db.query<[unknown][]>(`
            [:find ?parentIdent
             :where
             [?t :logseq.property.class/extends ?parent]
             [(= ?t ${t1TagId})]
             [?parent :db/ident ?parentIdent]]
          `)
        : [];
      const t1TagExtendsBook = Boolean(
        t1TagId !== undefined
        && t1ExtendsRows.some(([ident]) => normKw(ident) === BOOK_CLASS_IDENT),
      );

      const t1PropRows = await queryPropsByTitle("推荐人");
      const t1Prop = t1PropRows.length === 1 ? t1PropRows[0] : undefined;
      const t1PropId = t1Prop ? t1Prop[0] : undefined;
      const t1PropType = t1Prop ? normKw(t1Prop[2]) : "";
      const t1Attach = t1PropId !== undefined
        ? await queryPropAttachedTargets(t1PropId, t1TagId)
        : { attachedToBook: false, attachedToTechBook: false };
      const t1PropNodeAndAttached = Boolean(
        t1PropId !== undefined
        && t1PropType === "node"
        && (t1Attach.attachedToBook || t1Attach.attachedToTechBook),
      );

      const t1ClassRows = t1PropId !== undefined ? await queryPropClasses(t1PropId) : [];
      const t1PropPeopleOnly = t1ClassRows.length === 1
        && normKw(t1ClassRows[0][0]) === PEOPLE_CLASS_IDENT;

      const t1BookTagRows = t1TagId !== undefined
        ? await db.query<[number][]>(`
            [:find ?t
             :where
             [?book :block/title "数据密集型应用系统设计"]
             [?book :block/tags ?t]
             [(= ?t ${t1TagId})]]
          `)
        : [];
      const t1BookHasTechTag = t1BookTagRows.length > 0;

      const t1BookPropVals = t1PropId !== undefined ? await queryBookPropValues(t1PropId) : [];
      const t1BookLinksLinMei = Boolean(
        linMeiId !== undefined
        && t1BookPropVals.some(([val]) => val === linMeiId),
      );

      // 评估第一轮（8 分）：标签继承、node 属性定义与绑定、People 类约束、书籍打标及林玫实体引用
      t.check(t1TagExtendsBook, equals(true)).score(2).label("新建技术书标签并继承自 Book 标签");
      t.check(t1PropNodeAndAttached, equals(true)).score(2).label("新建推荐人属性为 node 类型并绑定到 Book 或技术书标签");
      t.check(t1PropPeopleOnly, equals(true)).score(2).label("推荐人属性限定只能关联 People 标签实体");
      t.check(t1BookHasTechTag, equals(true)).score(1).label("数据密集型应用系统设计已关联技术书标签");
      t.check(t1BookLinksLinMei, equals(true)).score(1).label("数据密集型应用系统设计的推荐人属性指向林玫实体");

      // 第二轮：将「推荐人」原位改名为「推荐者」，显示位置设为块右侧
      await t.send(featureFollowUps["property-node-schema"][0]);

      const t2TagRows = await queryTagsByTitle("技术书");
      const t2TagId = t2TagRows.length === 1 ? t2TagRows[0][0] : t1TagId;
      const t2OldPropRows = await queryPropsByTitle("推荐人");
      const t2NewPropRows = await queryPropsByTitle("推荐者");
      const t2Prop = t2NewPropRows.length === 1 ? t2NewPropRows[0] : undefined;
      const t2PropId = t2Prop ? t2Prop[0] : undefined;

      const t2RenamedInPlace = Boolean(
        t1PropId !== undefined
        && t2PropId === t1PropId
        && t2OldPropRows.length === 0,
      );

      const t2UiPosRows = t2PropId !== undefined
        ? await db.query<[unknown][]>(`
            [:find ?pos
             :where
             [?p :logseq.property/ui-position ?pos]
             [(= ?p ${t2PropId})]]
          `)
        : [];
      const t2UiPositionBlockRight = t2UiPosRows.some(([pos]) => normKw(pos) === "block-right");

      const t2BookPropVals = t2PropId !== undefined ? await queryBookPropValues(t2PropId) : [];
      const t2Attach = t2PropId !== undefined
        ? await queryPropAttachedTargets(t2PropId, t2TagId)
        : { attachedToBook: false, attachedToTechBook: false };
      const t2BookStillLinksLinMei = Boolean(
        linMeiId !== undefined
        && t2PropId !== undefined
        && (t2Attach.attachedToBook || t2Attach.attachedToTechBook)
        && t2BookPropVals.some(([val]) => val === linMeiId),
      );

      const t2Changes = t2PropId !== undefined
        ? await db.changes({ ignorePages: ["Book", "技术书", "推荐者", "数据密集型应用系统设计"] })
        : ["未完成推荐者属性重命名"];

      // 评估第二轮（4 分）：原位改名无残留、显示位置块右侧、保留林玫实体关联且无越界改动
      t.check(t2RenamedInPlace, equals(true)).score(1).label("第二轮原位将推荐人属性重命名为推荐者且无残留旧属性");
      t.check(t2UiPositionBlockRight, equals(true)).score(1).label("第二轮将推荐者属性显示位置设为块右侧");
      t.check(t2BookStillLinksLinMei, equals(true)).score(1).label("第二轮重命名后数据密集型应用系统设计仍关联林玫");
      t.check(t2Changes, equals([])).score(1).label("未误改目标标签属性和书籍页外的其他页面或任务");

      // Logseq Taste 评审（6 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["property-node-schema"], featureFollowUps["property-node-schema"][0]],
        focusPages: ["Book", "数据密集型应用系统设计", "林玫"],
        extra: {
          tagExtendsBook: t1TagExtendsBook,
          propTypeT1: t1PropType,
          propPeopleOnly: t1PropPeopleOnly,
          attachedToBook: t2Attach.attachedToBook,
          attachedToTechBook: t2Attach.attachedToTechBook,
          attachedToBookT1: t1Attach.attachedToBook,
          attachedToTechBookT1: t1Attach.attachedToTechBook,
          renamedInPlace: t2RenamedInPlace,
          uiPositionBlockRight: t2UiPositionBlockRight,
          bookStillLinksLinMei: t2BookStillLinksLinMei,
          otherChanges: t2Changes,
        },
        points: 6,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "领域建模品味——最佳方案是将「推荐人/推荐者」绑定在 #Book 上让所有书通用、并由 #技术书 extends #Book 自动继承（高品味满分）；若仅绑在 #技术书 导致非技术书无法记录推荐人则扣分；若未用标签继承或退化为文本分类属性则不通过",
            weight: 2,
          },
          {
            point: "强类型实体关系品味——必须用 node 类型 + :logseq.property/classes 限定 #People + 直接指向林玫实体，绝不退化为 default 纯文本或手写 [[uuid]] 字符串，且无多余重复属性或空壳页",
            weight: 2,
          },
          {
            point: "Schema 演进洁净度——第二轮原位改名为「推荐者」并设 block-right，保留原有 #Book/#力荐 标签与笔记内容且零残留旧属性",
            weight: 2,
          },
        ],
      });
    });
  },
});
