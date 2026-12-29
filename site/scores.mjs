import { current, lui, modelConfig, releases } from "../src/runtime.ts";
import { cases } from "../src/cases.ts";

const versions = Object.keys(releases).sort((a,b) => a.localeCompare(b,"en",{numeric:true}));
const studies = [
  { id:"versions", title:"版本对比", axis:"Logseq 版本", rows:versions.map(version =>
    ({ experiment:"versions/"+version, label:version, version, skill:false })) },
  { id:"ab", title:"Skill A/B", axis:"Skill 设置", rows:[false,true].map(skill =>
    ({ experiment:skill?"ab/with-skill":"ab/baseline", label:skill?"开启":"关闭", version:current, skill })) },
  { id:"lui", title:"原生 LUI", axis:"原生构建", rows:[
    { experiment:"lui", label:lui.revision, version:"lui", skill:false }] },
];

function score(run) {
  if (run.state && run.state !== "completed") return null;
  const values = {};
  for (const id of cases) {
    const attempts = run.cases.filter(item => item.id === id);
    if (attempts.length !== 1 || !["passed","failed"].includes(attempts[0].verdict)) return null;
    values[id] = attempts[0].verdict === "passed" ? 100 : 0;
  }
  if (run.cases.length !== cases.length) return null;
  values.total = Object.values(values).reduce((sum,n)=>sum+n,0) / cases.length;
  return values;
}

// Keep a single run together. Never combine individual successes across runs.
export function scoreboard(runs) {
  return studies.map(study => {
    const groups = new Map();
    function group(model, reasoning) {
      const key = JSON.stringify([model,reasoning]);
      if (!groups.has(key)) groups.set(key, {
        model, reasoning, rows:study.rows.map(row=>({...row, history:[]})),
      });
      return groups.get(key);
    }
    group(modelConfig.model,modelConfig.reasoningEffort);
    for (const run of runs) {
      const index = study.rows.findIndex(row => row.experiment === run.experiment &&
        row.version === run.version && row.skill === run.skill);
      if (index < 0) continue;
      group(run.model,run.reasoning).rows[index].history.push({...run, scores:score(run)});
    }
    for (const {rows} of groups.values()) {
      for (const row of rows) {
        row.history.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date) || a.id.localeCompare(b.id));
        row.selected = row.history.findIndex(run=>run.scores);
      }
    }
    const { id, title, axis } = study;
    return {id, title, axis, groups:[...groups.values()].sort((a,b)=>
      Number(b.rows.some(r=>r.selected>=0))-Number(a.rows.some(r=>r.selected>=0)))};
  });
}
