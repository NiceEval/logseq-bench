// Export the same public projection as Astro. Never serialize SDK locators.
import { writeFileSync } from "node:fs";
import { collectEnvRedactionSecrets, withInspectionReader } from "niceeval/inspection/host";
import { graphFlags } from "../src/graph.ts";
import { assertPublicSafe } from "./redact.js";
import { readerOptions, root } from "./results.js";
import { collectTraces } from "./traces.js";

const records = await withInspectionReader(readerOptions, async reader =>
  (await collectTraces(reader, graphFlags, true)).map(({ summary, detail }) => ({ summary, detail })));
if (!records.length) throw new Error("No published attempts match the current fixture");
const serialized = JSON.stringify({ fixtureDigest: graphFlags.fixtureDigest, records }) + "\n";
const envSecrets = collectEnvRedactionSecrets({ cwd: root, envFile: ".env", includeProcessEnv: true });
assertPublicSafe(serialized, envSecrets, "site/published.json");
writeFileSync(new URL("./published.json", import.meta.url), serialized);
console.log("Exported", records.length, "public attempts");
