// Runs have already been filtered by fixture and experiment on the host.
{
  const studies = JSON.parse($("#scores-data").textContent);
  const ids = Object.keys(data.prompts);
  const model = $("#model"), metric = $("#metric"), config = $("#configuration"), trial = $("#trial");
  const directions={
    handoff:["跨页检索","从临时调班记录里找到当班人","值班通讯录","十二月调班"],
    tasks:["任务更新","按会议的最新进展同步原任务","Atlas","Atlas 上线碰头"],
    outline:["交接整理","把未完事项按时间整理成清单","Atlas","Atlas 上线碰头"],
    tag:["决策归档","区分最终决定、讨论稿和已撤销的提议","Atlas 上线碰头","松果移动端评审"],
  };
  const criteria = {
    handoff:"姓名和房间号都要符合最新排班，整份笔记保持原样。",
    tasks:"在原任务上同步状态与优先级，保留其他任务及同名归档。",
    outline:"新增一个小标题和两个按时间排列的子块，核对日期、时间和事项，保留原任务。",
    tag:"只为两条最终决定关联已有标签，保留原文及其他讨论记录。",
  };
  const labels = {passed:"通过", failed:"未通过", error:"执行错误", skipped:"跳过"};
  const group = () => study.groups[model.selectedIndex];
  const selected = row => row.history[row.selected];
  const points = (row, key) => selected(row)?.scores[key] ?? null;
  const title = row => row.version === "lui" ? "LUI · "+row.label : row.version+" · Skill "+(row.skill?"开启":"关闭");
  const percent = n => n == null ? "—" : Number(n.toFixed(1))+"%";
  const date = value => new Date(value).toISOString().slice(0,16).replace("T"," ")+" UTC";
  let study;
  $("#notebook span").textContent = fmt(pages.length)+" 页";
  for (const id of ids) metric.add(new Option(directions[id][0],id));

  function showStudy(next) {
    study = next;
    for (const button of $("#studies").children) button.setAttribute("aria-pressed",button.dataset.study===study.id);
    model.replaceChildren();
    for (const entry of study.groups) model.add(new Option(entry.model+" · "+entry.reasoning));
    $("#trend-title").textContent = {versions:"版本趋势",ab:"Skill 对比",lui:"原生构建"}[study.id];
    showModel();
  }
  function showModel() {
    config.replaceChildren();
    const {rows} = group();
    for (const row of rows) config.add(new Option(title(row)));
    const graded = rows.filter(selected);
    const visible = graded.at(-1) || rows.findLast(r=>r.history.length) || rows.at(-1);
    $("#ranking-count").textContent = graded.length+" / "+rows.length+" 个配置已评分";
    $("#score-note").textContent = {
      versions:"同一模型与推理强度，Skill 关闭。点击分项查看对应任务。",
      ab:"同一发布版，对比预装和未预装 CLI Skill 的表现。",
      lui:"使用原生桌面的内置 API，成绩与发布版分开统计。",
    }[study.id];
    renderRanking();
    plot();
    choose(rows.indexOf(visible));
  }

  function renderRanking() {
    const rows = group().rows.map((row,i)=>({row,i,total:points(row,"total")}));
    rows.sort((a,b)=>(b.total??-1)-(a.total??-1) || b.i-a.i);
    let rank;
    const header = ["排名","Logseq","总分",...ids.map(id=>directions[id][0])];
    $("#ranking").innerHTML = '<table><thead><tr>'+header.map((h,i)=>'<th scope="col">'+(i<3?h:h.slice(0,2)+'<span>'+h.slice(2)+'</span>')+'</th>').join("")+
      '</tr></thead><tbody>'+rows.map(({row,i,total},index)=>{
        if (!index || rows[index-1].total!==total) rank=index+1;
        const note = total===null ? (row.history.length?"未完整":"待评测") : percent(total);
        const label = row.version==="lui" ? "LUI "+row.label : row.version;
        return '<tr data-row="'+i+'"><td>'+(total===null?"—":rank)+'</td><th scope="row">'+
          '<button data-details="'+i+'">'+esc(label)+'<small>'+(row.version==="lui"?"Native API":"Skill "+(row.skill?"开启":"关闭"))+
          '</small></button></th><td><button data-details="'+i+'" class="'+(total===null?"pending":"earned")+'">'+note+'</button></td>'+
          ids.map(id=>'<td><button data-details="'+i+'" data-task="'+id+'" aria-label="'+esc(title(row)+" "+directions[id][0])+
            '">'+percent(points(row,id))+'</button></td>').join("")+'</tr>';
      }).join("")+'</tbody></table>';
  }

  // Render real points only. Every missing version breaks the path.
  function plot() {
    const {rows} = group();
    const values = rows.map(row=>points(row,metric.value));
    const count = values.filter(v=>v!==null).length;
    const x = i => rows.length===1 ? 220 : 67+300*i/(rows.length-1);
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
    $("#trend-note").textContent = !count ? "完成评测后，按"+study.axis+"展示得分。" :
      count===1 ? "当前仅有一组完整成绩。" : study.axis+" · "+metric.selectedOptions[0].text+"（%）";
  }

  function choose(index) {
    config.selectedIndex=index;
    const row=group().rows[index];
    trial.replaceChildren();
    for (const run of row.history) {
      const status=run.scores ? percent(run.scores.total) : run.state==="interrupted"?"已中断":"未完整";
      trial.add(new Option(date(run.date)+" · "+status));
    }
    trial.hidden=row.history.length<2;
    trial.selectedIndex=Math.max(0,row.selected);
    renderTasks();
  }
  function renderTasks() {
    const row=group().rows[config.selectedIndex];
    const run=row.history[trial.selectedIndex];
    const open = new Set([...document.querySelectorAll("#tasks details[open]")].map(el=>el.id));
    const meta=run?'<div class="run-info">'+esc(date(run.date))+' · '+(run.scores?"总分 "+percent(run.scores.total):"未纳入排名")+
      ' · 本地复查 <code>pnpm run ne show run:'+esc(run.id)+'</code></div>':"";
    $("#tasks").innerHTML = meta+ids.map((id,i)=>{
      const [name,scope,...related]=directions[id];
      const result=run?.cases.find(item=>item.id===id);
      const verdict=result?.verdict;
      const time=result?.durationMs==null?"":" · "+(result.durationMs/1000).toFixed(1)+" 秒";
      const status=(labels[verdict] || (run?"未运行":"待评测"));
      const steps=result?.steps || [], reasons=result?.reasons || [];
      const calls=result?.actions || [];
      const detail = (steps.length?'<ol>'+steps.map(step=>'<li>'+esc(step)+'</li>').join("")+'</ol>':"")+
        (calls.length?'<h4>工具调用摘要</h4><p>'+calls.map(esc).join(" → ")+'</p>':"")+
        (reasons.length?'<h4>'+(verdict==="failed"?"未通过的检查":"运行说明")+'</h4><ul>'+reasons.map(reason=>'<li>'+esc(reason)+'</li>').join("")+'</ul>':"");
      return '<details id="task-'+id+'"'+(open.has("task-"+id)?" open":"")+'><summary><code class="num">0'+(i+1)+'</code><strong>'+
        name+'</strong><span>'+scope+'</span><em class="'+esc(verdict||"pending")+'">'+status+'</em></summary><article>'+
        '<p>'+esc(data.prompts[id])+'</p><div class="criteria">判分依据　'+criteria[id]+'</div><div>相关笔记　'+related.map(link).join("　·　")+'</div>'+
        '<div class="trace"><h4>执行记录 · '+status+time+'</h4>'+(detail||'<p>'+(result?"没有更多可公开的执行信息。":"这个配置还没有该任务的执行记录。")+
        '</p>')+'</div></article></details>';
    }).join("");
  }
  $("#ranking").onclick=e=>{
    const button=e.target.closest("button[data-details]");
    if(!button)return;
    choose(Number(button.dataset.details));
    const task=button.dataset.task && $("#task-"+button.dataset.task);
    if(task)task.open=true;
    $("#cases").scrollIntoView();
    (task?.querySelector("summary")||config).focus({preventScroll:true});
  };
  for(const option of studies){
    const button=document.createElement("button");
    button.dataset.study=option.id;
    button.textContent=option.title;
    button.onclick=()=>showStudy(option);
    $("#studies").append(button);
  }
  model.onchange=showModel;
  metric.onchange=plot;
  config.onchange=()=>choose(config.selectedIndex);
  trial.onchange=renderTasks;
  const hasRuns = test => studies.find(s=>s.groups.some(g=>g.rows.some(test)));
  showStudy(hasRuns(row=>row.selected>=0) || hasRuns(row=>row.history.length) || studies[0]);
}
