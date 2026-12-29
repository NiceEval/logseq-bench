import { defineEval } from "niceeval";
import { atLeast, equals, pattern, or, some } from "niceeval/expect";
import { withLogseq } from "../../src/logseq-db.ts";

export default defineEval({
  description: "跨页汇总重复上传/重复提交的踩坑记录与最终方案：新建「重复提交排查研究」页，关联已有标签（#Research 或 #复盘笔记），用 [[双链]] 引用原笔记，且不误改其他已有页面",
  async test(t) {
    await withLogseq(t, async db => {
      const turn = await t.send(
        "帮我新建一页「重复提交排查研究」，汇总库里关于重复上传和重复提交的踩坑记录和最终方案，记得引用原笔记并打上合适的标签。",
      );
      turn.succeeded();

      // 查出新建研究页的标签、全部正文块以及真实的 [[双链]] 引用目标
      const tags = await db.query<[string][]>(`
        [:find ?tagTitle
         :where
         [?p :block/title "重复提交排查研究"]
         [?p :block/tags ?t]
         [?t :block/title ?tagTitle]]
      `);
      const blocks = await db.query<[string][]>(`
        [:find ?text
         :where
         [?p :block/title "重复提交排查研究"]
         [?b :block/page ?p]
         [?b :block/title ?text]]
      `);
      const refs = await db.query<[string][]>(`
        [:find ?refTitle
         :where
         [?p :block/title "重复提交排查研究"]
         [?b :block/page ?p]
         [?b :block/refs ?r]
         [?r :block/title ?refTitle]]
      `);

      // 评估：页面关联已有研究/复盘标签、用双链引用至少两篇一手笔记、汇总原因与最终方案且不改其他页
      const body = blocks.map(([text]) => text).join("\n");
      const sources = new Set([
        "Atlas", "河狸书店", "Atlas 上线碰头", "Atlas 周二试用回访", "港湾剪藏", "林玫",
        "清风对账引擎", "客户端幂等键设计 RFC", "陈默", "2026-06 清风对账架构评审",
      ]);
      const cited = [...new Set(refs.map(([r]) => r).filter(r => sources.has(r)))];

      t.check(tags.map(([tag]) => tag), some(or(equals("Research"), equals("复盘笔记")))).label("关联已有研究或复盘标签");
      t.check(cited.length, atLeast(2)).label("用双链引用至少两篇原笔记");
      t.check(body, pattern(/重复|两遍|离线|去重|重放|收银台|库房|防抖|幂等/)).label("总结重复提交原因与早期误判");
      t.check(body, pattern(/单独|核对|照常入账/)).label("写明最终拍板方案");
      t.judge(
        { tags, blocks, refs },
        "评估 Logseq Taste：这份研究页是否按清晰的大纲层级拆分了多个子块（而非把整篇总结塞进单个大块）、自然使用了 [[双链]] 引用原始笔记、复用已有标签且没有引入孤儿属性或 AI 模板套话？",
      ).label("Logseq Taste 评审").gate(1);
      t.check(await db.changes({ ignorePages: ["重复提交排查研究"] }), equals([])).label("未误改其他页面或任务");
    });
  },
});
