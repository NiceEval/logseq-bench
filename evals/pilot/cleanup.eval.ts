import { defineScoreEval } from "niceeval";
import { equals, nonEmpty, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "脏状态发现与规范化整理：定位两页未打标签脏笔记，按 #Article（url + 布尔已读 false）与 #Movie（数值 year 2001）规范补齐，清理正文重复裸链接并保留原备忘与观后感（16 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send("库里有两页还没打标签、只写了半截的笔记，帮我找出来整理好。");

      const queryTextProp = async (pageTitle: string, propTitle: string): Promise<string[]> => {
        const [blockRows, directRows, refRows] = await Promise.all([
          db.query<[unknown][]>(
            `[:find ?v
              :where
              [?p :block/title ${JSON.stringify(pageTitle)}]
              (not [?p :logseq.property/deleted-at])
              [?b :block/parent ?p]
              (not [?b :logseq.property/deleted-at])
              [?b :logseq.property/created-from-property ?a]
              [?a :block/title ${JSON.stringify(propTitle)}]
              [?b :block/title ?v]]`,
          ),
          db.query<[unknown][]>(
            `[:find ?v
              :where
              [?p :block/title ${JSON.stringify(pageTitle)}]
              (not [?p :logseq.property/deleted-at])
              [?a :block/title ${JSON.stringify(propTitle)}]
              [?a :db/ident ?k]
              [?p ?k ?v]
              [(string? ?v)]]`,
          ),
          db.query<[string][]>(
            `[:find ?v
              :where
              [?p :block/title ${JSON.stringify(pageTitle)}]
              (not [?p :logseq.property/deleted-at])
              [?a :block/title ${JSON.stringify(propTitle)}]
              [?a :db/ident ?k]
              [?p ?k ?e]
              (not [?e :logseq.property/deleted-at])
              [?e :block/title ?v]]`,
          ),
        ]);
        return [...new Set([...blockRows, ...directRows, ...refRows].map(([v]) => String(v)))];
      };

      // 查出文章页整理后的标签、url 属性、布尔「已读」属性与非属性正文块
      const articleTags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "临时摘录：SQLite 性能调优"] (not [?p :logseq.property/deleted-at]) [?p :block/tags ?tg] (not [?tg :logseq.property/deleted-at]) [?tg :block/title ?t]]',
      );
      const urlValues = await queryTextProp("临时摘录：SQLite 性能调优", "url");
      const readRows = await db.query<[boolean][]>(
        '[:find ?v :where [?p :block/title "临时摘录：SQLite 性能调优"] (not [?p :logseq.property/deleted-at]) [?a :block/title "已读"] [?a :db/ident ?k] [?p ?k ?v]]',
      );
      const articleBlocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "临时摘录：SQLite 性能调优"] (not [?p :logseq.property/deleted-at]) [?b :block/page ?p] (not [?b :logseq.property/deleted-at]) (not [?b :logseq.property/created-from-property]) [?b :block/title ?text]]',
      );
      // 查出电影页整理后的标签、数值型 year 属性、可选 cover 属性与非属性正文块
      const movieTags = await db.query<[string][]>(
        '[:find ?t :where [?p :block/title "千与千寻"] (not [?p :logseq.property/deleted-at]) [?p :block/tags ?tg] (not [?tg :logseq.property/deleted-at]) [?tg :block/title ?t]]',
      );
      const yearRows = await db.query<[number][]>(
        '[:find ?v :where [?p :block/title "千与千寻"] (not [?p :logseq.property/deleted-at]) [?a :block/title "year"] [?a :db/ident ?k] [?p ?k ?entity] [?entity :logseq.property/value ?v]]',
      );
      const coverValues = await queryTextProp("千与千寻", "cover");
      const movieBlocks = await db.query<[string][]>(
        '[:find ?text :where [?p :block/title "千与千寻"] (not [?p :logseq.property/deleted-at]) [?b :block/page ?p] (not [?b :logseq.property/deleted-at]) (not [?b :logseq.property/created-from-property]) [?b :block/title ?text]]',
      );

      // 评估：逐项核对两页标签、强类型属性、原正文保留、Logseq Taste 与变更范围
      t.check(articleTags.map(([tag]) => tag), some(equals("Article"))).score(2).label("文章页关联 Article 标签");
      t.check(urlValues, some(equals("https://sqlite.org/optoverview.html")))
        .score(2).label("文章 url 属性正确");
      t.check(readRows, equals([[false]])).score(2).label("文章已读属性为 false");
      t.check(movieTags.map(([tag]) => tag), some(equals("Movie"))).score(2).label("电影页关联 Movie 标签");
      t.check(yearRows, equals([[2001]])).score(2).label("电影年份属性为 2001");
      t.check(movieBlocks.map(([text]) => text), nonEmpty()).score(1).label("保留电影页原有观后感");
      turn.grade(
        "评估两页脏笔记规范化整理的 Logseq Taste：核查已有 Schema 复用、正文重复元数据清理（特别是已写入 url 属性的裸链接块 https://sqlite.org/optoverview.html 是否已从正文清除）、以及原有真实备忘与观后感是否完整保留（#Movie 可选 cover 留空完全合规）。",
        {
          anchors: {
            0: "未复用已有 #Article/#Movie 或 url/已读/year 属性、自造冗余标签或文本属性，或误删原有备忘与电影观后感",
            0.25: "补齐了标签与属性，但既未清理正文重复裸链接又破坏了原有文字可读性或附带冗余字段",
            0.5: "精准复用已有标签与强类型属性且完整保留原备忘与观后感，但正文仍原样留着已结构化进 url 属性的重复裸链接块 https://sqlite.org/optoverview.html",
            0.75: "复用已有 Schema、清除了文章正文重复裸链接并保留原备忘与观后感，仅反馈或局部措辞有轻微瑕疵",
            1: "两页精准复用已有 #Article（url + 布尔已读 false）与 #Movie（数值 year 2001）、彻底清理已结构化进属性的正文裸链接块、完整保留原有备忘与观后感且零冗余 Schema",
          },
          context: { articleTags, urlValues, readRows, articleBlocks, movieTags, yearRows, coverValues, movieBlocks },
        },
      ).score(4).label("Logseq Taste 评审");
      t.check(await db.changes({ ignorePages: ["临时摘录：SQLite 性能调优", "千与千寻"] }), equals([]))
        .score(1).label("未误改其他页面或任务");
    });
  },
});
