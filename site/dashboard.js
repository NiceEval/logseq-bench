// Runs have already been filtered by fixture and experiment on the host.
{
  const $ = selector => document.querySelector(selector);
  const data = JSON.parse($("#scores-data").textContent);
  const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const ids = Object.keys(data.prompts);
  const model = $("#model"), metric = $("#metric");
  const directions={
    handoff:["跨页检索"],
    tasks:["任务更新"],
    outline:["交接整理"],
    tag:["决策归档"],
    research:["研究写作"],
    media:["书音影建卡"],
    event:["日志事件"],
    query:["属性查询"],
    "read-later":["稍后读"],
    "mixin-tag":["组合标签"],
    "fact-check":["纠偏核查"],
    weekly:["周报模板"],
    cleanup:["脏页整理"],
    "missing-entity":["缺失拒答"],
    "error-guard":["归档防误改"],
  };
  const group = () => data.groups[model.selectedIndex];
  const selected = row => row.history[row.selected];
  const points = (row, key) => selected(row)?.scores[key] ?? null;
  const percent = n => n == null ? "—" : Number(n.toFixed(1))+"%";
  const formatSpeed = ms => ms == null ? "—" : (ms / 1000).toFixed(1) + "s";
  const formatTokens = n => n == null ? "—" : n >= 1_000_000 ? (n / 1_000_000).toFixed(2) + "M" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(Math.round(n));
  const formatCost = usd => usd == null ? "—" : "$" + usd.toFixed(usd >= 1 ? 2 : 3);
  for (const id of ids) metric.add(new Option(directions[id][0],id));
  for (const entry of data.groups) model.add(new Option(entry.model+" "+entry.reasoning));

  function showModel() {
    renderRanking();
    plot();
  }

  function renderRanking() {
    const currentGroup = group();
    const modelLabel = esc(currentGroup.model + " (" + currentGroup.reasoning + ")");
    const rows = currentGroup.rows.map((row,i)=>({row,i,total:points(row,"total")}));
    rows.sort((a,b)=>(b.total??-1)-(a.total??-1) || b.i-a.i);
    let rank;
    const header = ["排名","Logseq","模型","通过率","通过题数","平均耗时","Token","花销"];
    $("#ranking").innerHTML = '<table><thead><tr>'+header.map(h=>'<th scope="col">'+h+'</th>').join("")+
      '</tr></thead><tbody>'+rows.map(({row,i,total},index)=>{
        if (!index || rows[index-1].total!==total) rank=index+1;
        const note = total===null ? (row.history.length?"未完整":"待评测") : percent(total);
        const passed = points(row,"passed");
        const count = points(row,"caseCount");
        const ratio = passed == null || count == null ? "—" : passed + " / " + count;
        return '<tr data-row="'+i+'"><td>'+(total===null?"—":rank)+'</td><th scope="row">'+
          esc(row.label)+'</th><td>'+modelLabel+'</td><td class="'+(total===null?"pending":"earned")+'">'+note+'</td>'+
          '<td>'+ratio+'</td>'+
          '<td>'+formatSpeed(points(row,"avgDurationMs"))+'</td>'+
          '<td>'+formatTokens(points(row,"totalTokens"))+'</td>'+
          '<td>'+formatCost(points(row,"totalCostUsd"))+'</td></tr>';
      }).join("")+'</tbody></table>';
  }

  // Render real points only. Every missing version breaks the path.
  function plot() {
    const {rows} = group();
    const values = rows.map(row=>points(row,metric.value));
    const count = values.filter(v=>v!==null).length;
    const x = i => rows.length===1 ? 220 : 68+276*i/(rows.length-1);
    const y = n => 158-1.32*n;
    let path = "";
    const ticks = [0,25,50,75,100].map(n=>
      '<text x="36" y="'+(y(n)+4)+'" text-anchor="end">'+n+'%</text><line x1="48" x2="388" y1="'+y(n)+'" y2="'+y(n)+'"/>').join("");
    const marks = rows.map((row,i)=>{
      const n = values[i];
      const caption = esc(row.label);
      if (n!==null) path += (values[i-1]==null?"M":"L")+x(i)+" "+y(n);
      const point = n===null ? "" : '<circle cx="'+x(i)+'" cy="'+y(n)+'" r="5"/>'+
        '<text class="mark" x="'+x(i)+'" y="'+(y(n)-11)+'">'+percent(n)+'</text>';
      return '<g text-anchor="middle"><text x="'+x(i)+'" y="184">'+caption+'</text>'+point+'</g>';
    }).join("");
    const summary = rows.map((r,i)=>r.label+" "+(values[i]==null?"待评测":percent(values[i]))).join("，");
    $("#plot").innerHTML = '<svg viewBox="0 0 404 196" role="img" aria-label="'+esc(summary)+'">'+ticks+
      '<path d="'+path+'"/>'+marks+'</svg>'+(count?"":'<span>暂无完整成绩</span>');
  }

  model.onchange=showModel;
  metric.onchange=plot;
  showModel();
}
