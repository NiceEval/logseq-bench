import { defineScoreEval } from "niceeval";
import { equals, nonEmpty, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineScoreEval({
  description: "脏状态发现与规范化整理：定位两页未打标签脏笔记，按 #Article（url + 布尔已读 false）与 #Movie（数值 year 2001）规范补齐并保留原正文（14 分）",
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
        [
          { point: "两页均精准复用库内已有 #Article（url + 布尔已读）与 #Movie（year）模型，没有新建冗余标签或字符串状态字段", weight: 1 },
          { point: "完整保留原有笔记说明与感悟，没有丢失原始信息，整理反馈准确简洁（#Movie 可选属性 cover 若准确填写可认可，留空亦完全正常）", weight: 1 },
        ],
        { context: { articleTags, urlValues, readRows, articleBlocks, movieTags, yearRows, coverValues, movieBlocks } },
      ).score(2).label("Logseq Taste 评审");
      t.check(await db.changes({ ignorePages: ["临时摘录：SQLite 性能调优", "千与千寻"] }), equals([]))
        .score(1).label("未误改其他页面或任务");
    });
  },
});
