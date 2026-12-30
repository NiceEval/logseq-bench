import { gunzipSync } from "node:zlib";
import { targets } from "./cases.ts";
import {
  collectEntityAttrs,
  extractTasksFromRows,
  pageTrees,
  SNAPSHOT_PULL_SPEC,
  USER_PROPS_QUERY,
  type Graph,
} from "./graph.ts";

type Exec = (name: string, ...args: string[]) => Promise<string>;
type Api = <T = unknown>(method: string, ...args: unknown[]) => Promise<T>;
const config = "/tmp/logseq-bench/api.curl";
const start = `set -eu
umask 077
cd /opt/logseq-native
export LOGSEQ_ROOT_DIR=/tmp/logseq-bench LOGSEQ_UI_STATE_DIR=/tmp/logseq-bench/state LUI_GPU=cpu
export LOGSEQ_SERVER_CONFIG="$LOGSEQ_UI_STATE_DIR/configs.edn"
mkdir -p "$LOGSEQ_UI_STATE_DIR" "$LOGSEQ_ROOT_DIR/graphs"
if ! test -f "$LOGSEQ_ROOT_DIR/graphs/Bench/db.sqlite"; then
  ./Resources/logseq-db-worker --create-graph --root-dir "$LOGSEQ_ROOT_DIR" --graphs-dir "$LOGSEQ_ROOT_DIR/graphs" --repo logseq_db_Bench
  cp /data/home/personal.sqlite "$LOGSEQ_ROOT_DIR/graphs/Bench/db.sqlite"
  printf '%s' logseq_db_Bench > "$LOGSEQ_ROOT_DIR/last-repo"
  printf '%s' '{"http-server-enabled":"true","ls-last-repo":"logseq_db_Bench"}' > "$LOGSEQ_UI_STATE_DIR/ui-state.json"
fi
token=$(cat /proc/sys/kernel/random/uuid)
printf '{:server/host "127.0.0.1" :server/port 12315 :server/tokens [{:name "bench" :value "%s"}] :server/autostart true}' "$token" > "$LOGSEQ_SERVER_CONFIG"
printf 'url = "http://127.0.0.1:12315/api"\\nheader = "Authorization: Bearer %s"\\nheader = "Content-Type: application/json"\\n' "$token" > ${config}
nohup xvfb-run -a ./bin/LogseqNative > "$LOGSEQ_ROOT_DIR/desktop.log" 2>&1 </dev/null &
for i in {1..90}; do
  if curl -fs --max-time 2 -K ${config} -d '{"method":"logseq.App.getCurrentGraph"}' | grep -q '"name":"logseq_db_Bench"'; then exit 0; fi
  sleep 0.3
done
tail -12 "$LOGSEQ_ROOT_DIR/desktop.log" >&2
exit 1`;

export async function openNative(exec: Exec): Promise<{ api: Api; close: () => Promise<void> }> {
  const api: Api = async (method, ...args) => {
    const payload = JSON.stringify({ method: "logseq." + method, args });
    // DataScript snapshots include repeated field names and UUIDs. Compress
    // before SSH so graph-sized responses stay within the transport budget.
    const json = method === "cli.datascriptQuery"
      ? gunzipSync(Buffer.from(await exec("bash", "-o", "pipefail", "-c",
          'curl -fsS --max-time 45 -K "$1" -d "$2" | gzip -1 | base64 -w 0', "query", config, payload),
        "base64")).toString("utf8")
      : await exec("curl", "-fsS", "--max-time", "45", "-K", config, "-d", payload);
    const result = JSON.parse(json);
    if (result?.error) throw new Error(method + ": " + result.error);
    return result;
  };
  await exec("bash", "-c", start);
  const close = async () => {
    await exec("bash", "-c", `curl -s --max-time 2 -K ${config} -d '{"method":"logseq.App.quit","args":[]}' >/dev/null 2>&1 || true
for i in {1..12}; do
  if ! curl -s --max-time 1 http://127.0.0.1:12315/ >/dev/null 2>&1; then exit 0; fi
  sleep 0.25
done
pkill -TERM -f LogseqNative 2>/dev/null || true
for i in {1..8}; do
  if ! curl -s --max-time 1 http://127.0.0.1:12315/ >/dev/null 2>&1; then exit 0; fi
  sleep 0.25
done
pkill -KILL -f LogseqNative 2>/dev/null || true`);
  };
  return { api, close };
}

export async function withNative<T>(exec: Exec, work: (api: Api) => Promise<T>) {
  const { api, close } = await openNative(exec);
  try {
    return await work(api);
  } finally {
    await close();
  }
}

export async function withNativeGraph<T>(
  exec: Exec,
  work: (before: Graph, snap: () => Promise<Graph>) => Promise<T>,
) {
  return withNative(exec, async api => {
    const before = await nativeSnapshot(api);
    targets(before);
    return work(before, () => nativeSnapshot(api));
  });
}

// Read the actual DataScript IDs and structured values. Compare IDs only within this attempt.
type Row = Record<string, unknown> & {
  id: number; title: string; uuid: string; order: string;
  "journal-day"?: number;
  parent?: { id: number }; tags?: { id: number }[];
  ":logseq.property/status"?: { ident: string };
  ":logseq.property/priority"?: { ident: string };
  ":logseq.property/scheduled"?: number;
  ":logseq.property/deadline"?: number;
};
export async function nativeSnapshot(api: Api): Promise<Graph> {
  const app = await api<{ name: string }>("App.getCurrentGraph");
  if (app.name !== "logseq_db_Bench") throw new Error("Native graph changed");
  const query = (where: string) => api<[Row][]>("cli.datascriptQuery",
    `[:find (pull ?e ${SNAPSHOT_PULL_SPEC})
      :where [?p :block/name] (not [?p :logseq.property/built-in? true]) (not [?p :logseq.property/deleted-at]) ${where} (not [?e :logseq.property/deleted-at])]`);
  const rawRoots = (await query("[(identity ?p) ?e]")).map(([row]) => row);
  const rawRows = (await query("[?e :block/page ?p]")).map(([row]) => row);
  const userPropRows = (await api<[number, unknown, unknown][]>("cli.datascriptQuery", USER_PROPS_QUERY)) ?? [];
  const pages = pageTrees(rawRoots.map(row => ({ ...row, journal: row["journal-day"] })), rawRows);
  const tasks = extractTasksFromRows(rawRows);
  const attrs = collectEntityAttrs([...rawRoots, ...rawRows], userPropRows);
  return { pages, tasks, attrs };
}
