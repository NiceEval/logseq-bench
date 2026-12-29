import { graphFlags } from "../src/graph.ts";
import { scoreboard } from "./scores.mjs";
import { readResults } from "./results.mjs";
import { topology } from "./topology.mjs";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { atlas } from "../evals/fixtures/vault.ts";
import { prompts } from "../src/cases.ts";
import { lui, releases } from "../src/runtime.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const logo = readFileSync(new URL("vendor/logseq.png", import.meta.url)).toString("base64");
const data = {
  ...atlas, digest: graphFlags.fixtureDigest, prompts, topology: topology(atlas),
  versions: Object.entries(releases).map(([name, release]) => [name, release.revision]),
  native: { run: lui.run, revision: lui.revision },
};
// Keep the corresponding source and notices accessible in the offline HTML.
const source = [
  "README.md", "dashboard.js", "dashboard.css", "scores.mjs", "topology.mjs", "vendor/logseq-layout.cljs", "vendor/rebuild.sh", "vendor/AGPL-3.0.txt",
  "vendor/NOTICES.txt", "viewer.js", "layout.css", "index.html", "vendor/logseq.css", "build.mjs",
].map(name => "======= " + name + " =======\n" + read(name)).join("\n\n");
const template = read("index.html")
  .replaceAll("@@logo@@", "data:image/png;base64," + logo)
  .replace("@@css@@", () => read("vendor/logseq.css") + read("layout.css") + read("dashboard.css"))
  .replace("@@data@@", () => JSON.stringify(data).replaceAll("<", "\\u003c"))
  .replace("@@js@@", () => read("vendor/logseq-layout.js") + "\n" + read("viewer.js") + "\n" + read("dashboard.js"))
  .replace("@@source@@", () => JSON.stringify(source).replaceAll("<", "\\u003c"));
export async function render() {
  const results = scoreboard(await readResults());
  return template.replace("@@scores@@", () => JSON.stringify(results).replaceAll("<", "\\u003c"));
}
const html = await render();
const output = new URL("dist/", import.meta.url);
mkdirSync(output, { recursive: true });
writeFileSync(new URL("index.html", output), html);
console.log("site/dist/index.html", data.id, data.pages.length, "pages", data.digest);
