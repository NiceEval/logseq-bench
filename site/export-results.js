// Export the same public projection as Astro. Never serialize SDK locators.
import { writeFileSync } from "node:fs";
import { withInspectionReader } from "niceeval/inspection/host";
import { graphFlags } from "../src/graph.ts";
import { readerOptions } from "./results.js";
import { collectTraces } from "./traces.js";

const records = await withInspectionReader(readerOptions, async reader =>
  (await collectTraces(reader, graphFlags, true)).map(({ summary, detail }) => ({ summary, detail })));
if (!records.length) throw new Error("No published attempts match the current fixture");
writeFileSync(new URL("./published.json", import.meta.url),
  JSON.stringify({ fixtureDigest: graphFlags.fixtureDigest, records }) + "\n");
console.log("Exported", records.length, "public attempts");
