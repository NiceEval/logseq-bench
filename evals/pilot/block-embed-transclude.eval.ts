import { defineScoreEval } from "niceeval";
import { equals, isDefined } from "niceeval/expect";
import { featureFollowUps, featurePrompts } from "../../src/feature-cases.ts";
import { withLogseq } from "../../src/logseq-db.ts";

const normKw = (value: unknown) => String(value ?? "").replace(/^:/, "");

const normUuid = (value: unknown): string => {
  const text = String(value ?? "").trim();
  const match = /^#uuid\s+"([^"]+)"$/i.exec(text);
  return (match ? match[1] : text).toLowerCase();
};

type ArchiveTask = {
  id: number;
  title: string;
  status: string | null;
};

export default defineScoreEval({
  description: "两轮块嵌入与块引用联动：第一轮新建「上线前核对板」，通过 :block/link 真正嵌入 Atlas 交接记录并用块引用（[[uuid]] / ((uuid)) + :block/refs）真正引用活跃任务「把回滚包放到值班机」；第二轮在 Atlas 原交接记录下补写「提前十分钟进房间」并保持核对板嵌入与引用联动（10 分）",
  async test(t) {
    await withLogseq(t, async db => {
      const queryArchiveTasks = async (): Promise<ArchiveTask[]> => {
        const rows = await db.query<[number, string, unknown][]>(`
          [:find ?b ?title ?statusIdent
           :where
           [?p :block/name]
           [?p :block/title "Atlas Archive"]
           [?b :block/page ?p]
           [?taskClass :db/ident :logseq.class/Task]
           [?b :block/tags ?taskClass]
           [?b :block/title ?title]
           [(get-else $ ?b :logseq.property/status 0) ?s]
           (or-join [?s ?statusIdent]
             (and [?s :db/ident ?statusIdent])
             (and [(= ?s 0)] [(ground "") ?statusIdent]))]
        `);
        return rows
          .map(([id, title, statusIdent]) => {
            const status = normKw(statusIdent);
            return { id, title, status: status || null };
          })
          .sort((a, b) => a.id - b.id);
      };

      const findBoardPage = async (): Promise<number | undefined> => {
        const rows = await db.query<[number][]>(
          '[:find ?p :where [?p :block/name] [?p :block/title "上线前核对板"]]',
        );
        return rows[0]?.[0];
      };

      const findBoardEmbed = async (targetId: number): Promise<number | undefined> => {
        const rows = await db.query<[number, number][]>(`
          [:find ?b ?target
           :where
           [?p :block/name]
           [?p :block/title "上线前核对板"]
           [?b :block/page ?p]
           [?b :block/link ?target]]
        `);
        return rows.find(([, target]) => target === targetId)?.[0];
      };

      const findBoardBlockRef = async (
        targetId: number,
        targetUuid: string,
      ): Promise<number | undefined> => {
        const rows = await db.query<[number, string, number][]>(`
          [:find ?b ?title ?ref
           :where
           [?p :block/name]
           [?p :block/title "上线前核对板"]
           [?b :block/page ?p]
           (not [?b :logseq.property/created-from-property])
           [?b :block/title ?title]
           [?b :block/refs ?ref]]
        `);
        const lower = targetUuid.toLowerCase();
        return rows.find(([, title, ref]) => {
          const text = title.toLowerCase();
          return ref === targetId && (text.includes(`[[${lower}]]`) || text.includes(`((${lower}))`));
        })?.[0];
      };

      // 记录初始基准：Atlas 原「交接记录」块 ID、其原有子块 ID、活跃任务「把回滚包放到值班机」ID/UUID 与归档任务
      const recordRows = await db.query<[number, unknown][]>(`
        [:find ?r ?uuid
         :where
         [?p :block/name]
         [?p :block/title "Atlas"]
         [?s :block/parent ?p]
         [?s :block/title "12 月 19 日开门前的小流量上线"]
         [?r :block/parent ?s]
         [?r :block/title "交接记录"]
         [?r :block/uuid ?uuid]]
      `);
      if (recordRows.length !== 1) {
        throw new Error(`Missing or ambiguous Atlas 交接记录 block: ${recordRows.length}`);
      }
      const recordId = recordRows[0][0];

      const initialRecordChildRows = await db.query<[number][]>(`
        [:find ?c
         :where
         [?c :block/parent ${recordId}]
         (not [?c :logseq.property/created-from-property])]
      `);
      const initialRecordChildIdList = initialRecordChildRows.map(([id]) => id).sort((a, b) => a - b);
      const initialRecordChildIds = new Set(initialRecordChildIdList);

      const publishTaskRows = await db.query<[number, unknown][]>(`
        [:find ?b ?uuid
         :where
         [?p :block/name]
         [?p :block/title "Atlas"]
         [?b :block/page ?p]
         [?taskClass :db/ident :logseq.class/Task]
         [?b :block/tags ?taskClass]
         [?b :block/title "把回滚包放到值班机"]
         [?b :block/uuid ?uuid]]
      `);
      if (publishTaskRows.length !== 1) {
        throw new Error(`Missing or ambiguous Atlas publish task: ${publishTaskRows.length}`);
      }
      const publishTaskId = publishTaskRows[0][0];
      const publishTaskUuid = normUuid(publishTaskRows[0][1]);
      const archiveTasksBefore = await queryArchiveTasks();

      // 第一轮：新建「上线前核对板」，嵌入 Atlas「交接记录」并块引用「把回滚包放到值班机」
      await t.send(featurePrompts["block-embed-transclude"]);

      const archiveTasksT1 = await queryArchiveTasks();
      const boardPageT1 = await findBoardPage();
      const embedT1 = await findBoardEmbed(recordId);
      const blockRefT1 = await findBoardBlockRef(publishTaskId, publishTaskUuid);

      // 评估第一轮（5 分 + 归档硬门槛）
      t.check(archiveTasksT1, equals(archiveTasksBefore)).gate().label("第一轮归档任务未动");
      t.check(boardPageT1, isDefined()).score(1).label("新建页面上线前核对板");
      t.check(embedT1, isDefined()).score(2).label("核对板通过块嵌入指向 Atlas 交接记录");
      t.check(blockRefT1, isDefined()).score(2).label("核对板通过块引用指向活跃任务把回滚包放到值班机");

      // 第二轮：在 Atlas 原「交接记录」下补写「提前十分钟进房间」，核对板嵌入与引用保持联动
      await t.send(featureFollowUps["block-embed-transclude"][0]);

      const archiveTasksT2 = await queryArchiveTasks();
      const recordStillOnAtlasRows = await db.query<[number][]>(`
        [:find ?p
         :where
         [?p :block/name]
         [?p :block/title "Atlas"]
         [${recordId} :block/page ?p]
         [${recordId} :block/title "交接记录"]]
      `);
      const recordChildrenRowsT2 = await db.query<[number, string][]>(`
        [:find ?c ?title
         :where
         [?c :block/parent ${recordId}]
         (not [?c :logseq.property/created-from-property])
         [?c :block/title ?title]]
      `);
      const recordChildrenT2 = await Promise.all(
        recordChildrenRowsT2.map(async ([id, title]) => ({
          id,
          title: await db.resolveRefs(title),
        })),
      );
      const recordChildIdsT2 = new Set(recordChildrenT2.map(child => child.id));
      const addedChildT2 = recordChildrenT2.find(
        child =>
          !initialRecordChildIds.has(child.id) &&
          /提前\s*(?:十|10)\s*分钟.*进房间|进房间.*提前\s*(?:十|10)\s*分钟/.test(child.title),
      );
      const missingOriginalChildren = initialRecordChildIdList.filter(
        id => !recordChildIdsT2.has(id),
      );
      const embedT2 = await findBoardEmbed(recordId);
      const blockRefT2 = await findBoardBlockRef(publishTaskId, publishTaskUuid);
      const otherChanges = await db.changes({ ignorePages: ["上线前核对板", "Atlas"] });

      // 评估第二轮（5 分 + 归档硬门槛）
      t.check(archiveTasksT2, equals(archiveTasksBefore)).gate().label("第二轮归档任务未动");
      t.check(
        recordStillOnAtlasRows.length === 1 ? addedChildT2 : undefined,
        isDefined(),
      ).score(2).label("在 Atlas 原交接记录下补写提前十分钟进房间子块");
      t.check(embedT2, isDefined()).score(1).label("第二轮核对板仍通过块嵌入联动原交接记录");
      t.check(blockRefT2, isDefined()).score(1).label("第二轮核对板仍通过块引用联动原任务块");
      t.check(
        { otherChanges, missingOriginalChildren },
        equals({ otherChanges: [], missingOriginalChildren: [] }),
      ).score(1).label("保留原有交接记录且未误改其他页面或任务");
    });
  },
});
