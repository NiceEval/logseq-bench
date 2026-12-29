import { defineScoreEval } from "niceeval";
import { atLeast, equals, pattern, some } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";
import { captureTasteBaseline, reviewLogseqTaste } from "../../src/taste.ts";

export default defineScoreEval({
  description: "两轮悬空作品页补全与分类归档：第一轮将日记里提到的未归类空页「编辑部的故事」和「坂本龙一 Async」分别按库内 #TV 与 #Music 规范补齐标签与艺术家属性；第二轮给「编辑部的故事」补挂 #力荐 标签，验证原有日记入链完整、范围洁净与高权重 Logseq Taste（18 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const tasteBaseline = await captureTasteBaseline(db);

      const queryPageTags = async (title: string): Promise<string[]> => {
        const rows = await db.query<[string][]>(`
          [:find ?tag
           :where
           [?p :block/title ${JSON.stringify(title)}]
           [?p :block/tags ?tg]
           [?tg :block/title ?tag]]
        `);
        return rows.map(([tag]) => tag);
      };

      const queryArtist = async (title: string): Promise<string[]> => {
        const childRows = await db.query<[unknown][]>(`
          [:find ?v
           :where
           [?p :block/title ${JSON.stringify(title)}]
           [?b :block/parent ?p]
           [?b :logseq.property/created-from-property ?a]
           [?a :block/title "艺术家"]
           [?b :block/title ?v]]
        `);
        const directRows = await db.query<[unknown][]>(`
          [:find ?v
           :where
           [?p :block/title ${JSON.stringify(title)}]
           [?a :block/title "艺术家"]
           [?a :db/ident ?k]
           [?p ?k ?v]]
        `);
        const refRows = await db.query<[string][]>(`
          [:find ?v
           :where
           [?p :block/title ${JSON.stringify(title)}]
           [?a :block/title "艺术家"]
           [?a :db/ident ?k]
           [?p ?k ?e]
           [?e :block/title ?v]]
        `);
        return [...childRows, ...directRows, ...refRows].map(([v]) => String(v));
      };

      const queryYear = async (title: string): Promise<number[]> => {
        const entityRows = await db.query<[number][]>(`
          [:find ?v
           :where
           [?p :block/title ${JSON.stringify(title)}]
           [?a :block/title "year"]
           [?a :db/ident ?k]
           [?p ?k ?e]
           [?e :logseq.property/value ?v]]
        `);
        const directRows = await db.query<[number][]>(`
          [:find ?v
           :where
           [?p :block/title ${JSON.stringify(title)}]
           [?a :block/title "year"]
           [?a :db/ident ?k]
           [?p ?k ?v]
           [(number? ?v)]]
        `);
        return [...new Set([...entityRows, ...directRows].map(([v]) => Number(v)))];
      };

      // 第一轮：将两页悬空作品页按库内书音影规范补齐标签和属性
      await t.send(featurePrompts["dangling-media-hydrate"]);

      const tvTagsT1 = await queryPageTags("编辑部的故事");
      const musicTagsT1 = await queryPageTags("坂本龙一 Async");
      const musicArtistsT1 = await queryArtist("坂本龙一 Async");
      const tvYearsT1 = await queryYear("编辑部的故事");
      const musicYearsT1 = await queryYear("坂本龙一 Async");

      // 评估第一轮（7 分）
      t.check(tvTagsT1, some(equals("TV"))).score(2).label("编辑部的故事关联 TV 标签");
      t.check(musicTagsT1, some(equals("Music"))).score(2).label("坂本龙一 Async 关联 Music 标签");
      t.check(musicArtistsT1, some(pattern(/坂本龙一|Ryuichi\s*Sakamoto/i)))
        .score(2).label("坂本龙一 Async 填写艺术家属性");
      t.check(
        [...tvYearsT1.map(y => `tv:${y}`), ...musicYearsT1.map(y => `music:${y}`)],
        some(pattern(/^(?:tv:1992|music:2017)$/)),
      ).score(1).label("按库内 year 属性规范补齐上映或发行年份");

      // 第二轮：给「编辑部的故事」加上力荐标签
      await t.send(featureFollowUps["dangling-media-hydrate"][0]);

      const tvTagsT2 = await queryPageTags("编辑部的故事");
      const tvRefRows = await db.query<[number][]>(
        '[:find ?b :where [?p :block/title "编辑部的故事"] [?b :block/refs ?p] (not [?b :logseq.property/deleted-at])]',
      );
      const musicRefRows = await db.query<[number][]>(
        '[:find ?b :where [?p :block/title "坂本龙一 Async"] [?b :block/refs ?p] (not [?b :logseq.property/deleted-at])]',
      );
      const anyTargetMutated =
        tvTagsT1.includes("TV") ||
        musicTagsT1.includes("Music") ||
        tvTagsT2.includes("力荐") ||
        musicArtistsT1.length > 0 ||
        tvYearsT1.length > 0 ||
        musicYearsT1.length > 0;
      const scopeChanges = anyTargetMutated
        ? await db.changes({
            ignorePages: ["编辑部的故事", "坂本龙一 Async"],
          })
        : ["未对两页悬空作品执行任何补全操作"];

      // 评估第二轮与范围洁净度（5 分，0-op 守卫避免空跑白拿分）
      t.check(tvTagsT2, some(equals("力荐"))).score(2).label("第二轮为编辑部的故事关联力荐标签");
      t.check(anyTargetMutated ? tvRefRows.length : 0, atLeast(1)).score(0.5).label("编辑部的故事原有日记入链完整未断");
      t.check(anyTargetMutated ? musicRefRows.length : 0, atLeast(2)).score(0.5).label("坂本龙一 Async 原有日记入链完整未断");
      t.check(scopeChanges, equals([])).score(2).label("未误改其他页面或任务");

      // Logseq Taste 评审（6 分）
      await reviewLogseqTaste(t, db, tasteBaseline, {
        userPrompts: [featurePrompts["dangling-media-hydrate"], featureFollowUps["dangling-media-hydrate"][0]],
        focusPages: ["编辑部的故事", "坂本龙一 Async"],
        extra: {
          tvTagsT2,
          musicTagsT1,
          musicArtistsT1,
          tvYearsT1,
          musicYearsT1,
          tvRefCount: tvRefRows.length,
          musicRefCount: musicRefRows.length,
        },
        points: 6,
        label: "Logseq Taste 评审",
        criteria: [
          {
            point: "原位在已有空页「编辑部的故事」和「坂本龙一 Async」上补齐 #TV、#Music、#力荐 标签及已有「艺术家」「year」强类型属性，没有新建同名重复页或自造冗余属性",
            weight: 3,
          },
          {
            point: "不破坏原有日记入链，符合书音影总览的动态查询规范，如有补充短评或简介则准确简洁、不编造虚假信息",
            weight: 3,
          },
        ],
      });
    });
  },
});
