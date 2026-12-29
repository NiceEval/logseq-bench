"use strict";
const $ = selector => document.querySelector(selector);
const data = JSON.parse($("#fixture").textContent);
const pages = data.pages;
$("#as-of").textContent=data.asOf;
const fmt = n => n.toLocaleString("en-US");
const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const tagPages = data.tags.map(name => ({title:"#"+name,group:"标签",tag:true,outline:[],tasks:[]}));
const items = [...pages,...tagPages];
const byName = new Map(items.map(p=>[p.title,p]));
const source = JSON.parse($("#source-code").textContent);
$("#source").href = URL.createObjectURL(new Blob([source],{type:"text/plain;charset=utf-8"}));
const link = title => byName.has(title) ? '<a href="#page/'+encodeURIComponent(title)+'">'+esc(title)+'</a>' : esc(title);
const flatten = nodes => nodes.flatMap(n=>[n,...flatten(n.children||[])]);
const groups = new Map();
const edges = [];
let blockCount=0, taskCount=0;
for(const [i,p] of items.entries()){
  p.id=String(i);
  p.kind=p.tag?"tag":p.journal?"journal":"page";
  p.label=p.title;
  p.incoming=new Set();
  p.outgoing=new Set();
  p.related=new Set();
  const group=groups.get(p.group)||[];
  group.push(p);
  groups.set(p.group,group);
}
for(const p of pages){
  const nodes=flatten([...p.outline,...p.tasks]);
  blockCount+=nodes.length;
  taskCount+=p.tasks.length;
  p.lines=nodes.map(n=>[n.title,...(n.tags||[]).map(t=>"#"+t),n.deadline,n.status,n.priority].filter(Boolean).join(" "));
}
for(const [from,target] of data.topology.links){
  const p=items[from],to=items[target];
  to.incoming.add(p);
  p.outgoing.add(to);
  p.related.add(to);
  to.related.add(p);
  edges.push({source:p.id,target:to.id});
}
for(const p of tagPages)p.lines=[];
$(".version").textContent=data.id.split("-").at(-1);
$(".version").title=data.digest;
$(".counts").innerHTML=[[pages.length,"页面"],[blockCount,"块"],[taskCount,"任务"],[tagPages.length,"标签"]]
  .map(([n,s])=>'<span><b>'+fmt(n)+'</b> '+s+'</span>').join("");
const category=$("#category");
category.add(new Option("浏览分类",""));
for(const [group,list] of groups)category.add(new Option(group+" · "+list.length,group));

const svg=$("#network");
let current, hover, layout, globalView=false;
let zoom=1, pan=[0,0], drag, globalLayout;
const graphWidth=()=>svg.clientWidth;
const graphHeight=()=>svg.clientHeight;
function neighborhood(p){
  // Keep every direct reference, then show a bounded sample of the next level.
  const local=new Set([p,...p.related]);
  for(const neighbor of p.related) {
    for(const next of neighbor.related) {
      if(local.size>=62)break;
      local.add(next);
    }
  }
  return [...local];
}
function simulate(selected,root){
  const ids=new Set(selected.map(p=>p.id));
  const links=edges.filter(e=>ids.has(e.source)&&ids.has(e.target));
  const degree=Object.fromEntries(selected.map(p=>[p.id,0]));
  for(const edge of links){degree[edge.source]++;degree[edge.target]++;}
  const nodes=selected.map(p=>({id:p.id,kind:p.kind,"root?":p===root}));
  const positions=root?LogseqLayout.layout(nodes,links,"page",degree):
    data.topology.coords.map(([x,y,radius,degree],i)=>({...nodes[i],x,y,radius,degree}));
  for(const n of positions)n.label=items[Number(n.id)].title;
  const byId=new Map(positions.map(n=>[n.id,n]));
  const xs=positions.map(n=>n.x),ys=positions.map(n=>n.y);
  const minX=Math.min(...xs),maxX=Math.max(...xs);
  const minY=Math.min(...ys),maxY=Math.max(...ys);
  return {positions,byId,links,minX,maxX,minY,maxY};
}
function drawGraph(){
  zoom=1;pan=[0,0];hover=null;
  layout=globalView?(globalLayout??=simulate(items,null)):simulate(neighborhood(current),current);
  const {positions,links,byId}=layout;
  svg.classList.toggle("overview",globalView);
  $("#near").setAttribute("aria-pressed",String(!globalView));
  $("#all").setAttribute("aria-pressed",String(globalView));
  $(".legend").textContent=fmt(positions.length)+" 个节点 · "+fmt(links.length)+" 条引用";
  svg.innerHTML='<g id="world">'+links.map(e=>{
    const a=byId.get(e.source),b=byId.get(e.target);
    return '<line class="edge" x1="'+a.x+'" x2="'+b.x+'" y1="'+a.y+'" y2="'+b.y+'"/>';
  }).join("")+positions.map((n,i)=>'<g class="dot" role="button" tabindex="'+(i<40||n.id===current.id?0:-1)+'" data-id="'+n.id+'" aria-label="'+esc(n.label)+
    '" transform="translate('+n.x+' '+n.y+')"><circle class="'+(n.kind==="tag"?"tag":n.degree>3?"hub":"")+'" r="'+n.radius+'"/><title>'+esc(n.label)+'</title></g>').join("")+'</g><g id="labels"></g>';
  layout.dots=svg.querySelectorAll(".dot");
  layout.lines=svg.querySelectorAll(".edge");
  transform();
  highlight();
}
function highlight(){
  const target=hover||current;
  layout.lines.forEach((line,i)=>{
    const edge=layout.links[i];
    line.classList.toggle("hot",edge.source===target.id||edge.target===target.id);
  });
  layout.dots.forEach((dot,i)=>{
    const n=layout.positions[i];
    const p=items[+n.id];
    dot.setAttribute("aria-pressed",String(p===current));
    dot.classList.toggle("nearby",target.related.has(p)||target===p);
  });
  drawLabels();
}
function transform(){
  const {minX,minY,maxX,maxY}=layout;
  const w=graphWidth(),h=graphHeight();
  const sx=(w-85)/Math.max(1,maxX-minX),sy=(h-153)/Math.max(1,maxY-minY);
  const scale=Math.min(sx,sy,1.35)*zoom;
  // A bounded horizontal stretch uses the space available in wide viewports.
  const scaleX=scale*Math.min(globalView?1.6:2.1,Math.max(1,sx/sy));
  const x=w/2-(minX+maxX)/2*scaleX+pan[0],y=h/2-(minY+maxY)/2*scale+pan[1];
  $("#world").setAttribute("transform","translate("+x+" "+y+") scale("+scaleX+" "+scale+")");
  layout.transform={x,y,scale,scaleX};
  layout.dots.forEach((dot,i)=>{
    const n=layout.positions[i];
    const r=Math.min(15,Math.max(globalView?1.65:4.4,n.radius*scale));
    dot.firstElementChild.setAttribute("transform","scale("+(r/n.radius/scaleX)+" "+(r/n.radius/scale)+")");
    n.screenRadius=r;
  });
  drawLabels();
}
function drawLabels(){
  const {x,y,scale,scaleX}=layout.transform;
  const w=graphWidth(),h=graphHeight(),small=w<500;
  const point=n=>({x:n.x*scaleX+x,y:n.y*scale+y,id:n.id,degree:n.degree,label:n.label,kind:n.kind});
  const pinned=hover?[hover.id,current.id]:[current.id];
  const overview=globalView&&zoom<1.75;
  const labels=overview?[]:LogseqLayout.select_label_node_ids(layout.positions.map(point),{
    viewport:{"min-x":0,"max-x":w,"min-y":0,"max-y":h},transform:{x:0,y:0,scale:1},
    "screen-cell-width":small?92:126,"screen-cell-height":small?34:46,
    "max-labels":small?14:globalView?20:38,"pinned-node-ids":pinned
  });
  const boxes=[],output=[];
  for(const id of new Set([...pinned,...labels])){
    const node=layout.byId.get(id);
    if(!node)continue;
    const p=point(node),active=hover?.id===id||current.id===id;
    const label=LogseqLayout.label_display_text(p.label,hover?.id===id);
    const textWidth=Array.from(label).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.6),0)*(small?11:13)+10;
    const cx=Math.min(w-textWidth/2-6,Math.max(textWidth/2+6,p.x));
    const cy=p.y+node.screenRadius+(small?13:16);
    if(p.x<0||p.x>w||cy<51||cy>h-42) continue;
    if(boxes.some(box=>Math.abs(cy-box.y)<20&&Math.abs(cx-box.x)<(textWidth+box.width)/2+4))continue;
    boxes.push({x:cx,y:cy,width:textWidth});
    output.push('<text data-id="'+id+'" x="'+cx+'" y="'+cy+'" text-anchor="middle" class="'+(active?"focus":"")+'">'+esc(label)+'</text>');
  }
  if(overview)for(const [name,entries] of groups){
    const points=entries.map(p=>point(layout.byId.get(p.id)));
    const cx=points.reduce((n,p)=>n+p.x,0)/points.length;
    let cy=Math.max(...points.map(p=>p.y))+15;
    if(boxes.some(b=>Math.abs(cy-b.y)<17&&Math.abs(cx-b.x)<(b.width+48)/2))
      cy=Math.min(...points.map(p=>p.y))-8;
    if(cy>h-37||cy<51||cx<20||cx>w-20)continue;
    if(boxes.some(b=>Math.abs(cy-b.y)<17&&Math.abs(cx-b.x)<(b.width+48)/2))continue;
    boxes.push({x:cx,y:cy,width:48});
    output.push('<text data-group="'+esc(name)+'" x="'+cx+'" y="'+cy+'" text-anchor="middle">'+esc(name)+'</text>');
  }
  $("#labels").innerHTML=output.join("");
}
function scale(factor){
  const next=Math.min(18,Math.max(.6,zoom*factor));
  pan=pan.map(v=>v*next/zoom);zoom=next;transform();
}
$("#plus").onclick=()=>scale(1.3);
$("#minus").onclick=()=>scale(1/1.3);
$("#reset").onclick=()=>{zoom=1;pan=[0,0];transform();};
$("#near").onclick=()=>{globalView=false;drawGraph();};
$("#all").onclick=()=>{globalView=true;drawGraph();};
const targetNode=e=>e.target.closest("[data-id]");
svg.onkeydown=e=>{
  const node=targetNode(e);
  if(node&&(e.key==="Enter"||e.key===" ")){
    e.preventDefault();
    go(items[node.dataset.id]);
  }
};
svg.onpointerdown=e=>{
  if(e.button!==0)return;
  if(e.target.dataset.group){
    category.value=e.target.dataset.group;
    category.onchange();
    return;
  }
  const hit=targetNode(e);
  drag={id:hit?.dataset.id,x:e.clientX,y:e.clientY,start:pan};
  svg.setPointerCapture(e.pointerId);
};
svg.onpointermove=e=>{
  if(!drag){
    const hit=targetNode(e);
    const next=hit?items[hit.dataset.id]:null;
    if(next!==hover){hover=next;highlight();}
    return;
  }
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<5)return;
  drag.moved=true;pan=[drag.start[0]+dx,drag.start[1]+dy];transform();
};
svg.onpointerup=()=>{
  if(drag&&!drag.moved&&drag.id!=null)go(items[drag.id]);
  drag=null;
};
svg.onlostpointercapture=()=>{drag=null;};
svg.onpointerleave=()=>{if(hover){hover=null;highlight();}};
new ResizeObserver(()=>{if(layout)transform();}).observe(svg);

const reader=$("#page");
function rich(title){
  return title.split(/(\[\[[^\]]+\]\])/g).map(part=>part.startsWith("[[")&&part.endsWith("]]")
    ?"[["+link(part.slice(2,-2))+"]]":esc(part)).join("");
}
function block(n){
  const title=rich(n.title)+(n.tags||[]).map(tag=>" "+link("#"+tag)).join("");
  const task=n.status?'<span class="task-state">'+esc(n.status.toUpperCase())+'</span> ':"";
  const meta=n.priority?'<div class="task-meta">优先级 '+esc(n.priority)+(n.deadline?" · 截止 "+esc(n.deadline):"")+'</div>':"";
  if(!n.children?.length)return '<div class="leaf">'+task+title+meta+'</div>';
  return '<details open><summary><span>'+task+title+'</span></summary>'+meta+'<ul>'+
    n.children.map(child=>'<li>'+block(child)+'</li>').join("")+'</ul></details>';
}
function relatedHtml(pages,label){
  return '<div class="back"><h3>'+label+' · '+pages.size+'</h3>'+[...pages].map(p=>link(p.title)).join("")+'</div>';
}
function selectPage(p){
  current=p;
  const total=flatten([...p.outline,...p.tasks]).length;
  reader.innerHTML='<div class="reader-head"><span>'+esc(p.group)+'</span><span>只读 · '+total+' 块</span></div>'+
    '<h2>'+esc(p.title)+'</h2>'+p.outline.map(block).join("")+
    (p.tasks.length?'<h3>任务 · '+p.tasks.length+'</h3>'+p.tasks.map(block).join(""):"")+
    (p.outgoing.size?relatedHtml(p.outgoing,"页面引用"):"")+relatedHtml(p.incoming,p.tag?"关联页面":"反向链接");
  reader.scrollTop=0;
  drawGraph();
}
function go(p){
  const hash="#page/"+encodeURIComponent(p.title);
  if(location.hash===hash)route();else location.hash=hash;
}
function route(initial=false){
  let p;
  if(location.hash.startsWith("#page/")){
    try{p=byName.get(decodeURIComponent(location.hash.slice(6)));}catch{p=undefined;}
  }
  if(initial||p)selectPage(p||byName.get("Atlas")||pages[0]);
  if(p){
    const target=matchMedia("(max-width:760px)").matches?reader:$("#graph");
    target.scrollIntoView({block:"nearest"});
  }
}
window.addEventListener("hashchange",()=>route());
route(true);
const input=$("#search"),matches=$("#matches");
function results(limit=60){
  const query=input.value.trim().toLowerCase();
  const hit=s=>s.toLowerCase().includes(query);
  const found=(groups.get(category.value)||items).filter(p=>hit(p.title)||p.lines.some(hit))
    .sort((a,b)=>Number(hit(b.title))-Number(hit(a.title)));
  matches.replaceChildren();
  if(!found.length)matches.textContent="没有匹配的页面";
  for(const p of found.slice(0,limit)){
    const b=document.createElement("button");
    b.innerHTML=esc(p.title)+"<small>"+esc(p.group+(query&&p.lines.some(hit)?" · "+p.lines.find(hit):""))+"</small>";
    b.onclick=()=>{matches.hidden=true;input.value="";input.blur();go(p);};
    matches.append(b);
  }
  if(found.length>limit){
    const more=document.createElement("button");
    more.textContent="显示更多 · 还有 "+fmt(found.length-limit)+" 项";
    more.onclick=e=>{e.stopPropagation();results(limit+60);};
    matches.append(more);
  }
  matches.hidden=false;
}
input.oninput=input.onfocus=()=>results();
category.onchange=()=>{input.value="";input.focus();results();};
input.onkeydown=e=>{
  if(e.key==="Enter")matches.querySelector("button")?.click();
  if(e.key==="ArrowDown"){e.preventDefault();matches.querySelector("button")?.focus();}
};
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".search,#category,[data-group]"))matches.hidden=true;});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){matches.hidden=true;input.blur();}
  if(e.key==="/"&&document.activeElement!==input&&!$("#run").open){e.preventDefault();input.focus();}
});
const directions={
  handoff:["跨页检索","从临时调班记录里找到当班人","值班通讯录","十二月调班"],
  tasks:["任务更新","按会议的最新进展同步原任务","Atlas","Atlas 上线碰头"],
  outline:["交接整理","把未完事项按时间整理成清单","Atlas","Atlas 上线碰头"],
  tag:["决策归档","区分最终决定、讨论稿和已撤销的提议","Atlas 上线碰头","松果移动端评审"],
};
$("#tasks").innerHTML=Object.entries(data.prompts).map(([id,request],i)=>{
  const [title,scope,...related]=directions[id];
  return '<details><summary><code class="num">0'+(i+1)+'</code><strong>'+title+'</strong><span>'+scope+
    '</span></summary><article><p>'+esc(request)+'</p>相关笔记　'+related.map(link).join("　·　")+'</article></details>';
}).join("");
$("#versions").innerHTML=data.versions.map(([name,revision])=>
  '<div class="row"><strong>Logseq '+esc(name)+'</strong><span>CLI · Skill 关闭</span><code>'+esc(revision)+'</code></div>').join("")+
  '<a class="row" href="https://github.com/logseq/logseq/actions/runs/'+data.native.run+'"><strong>Logseq LUI ↗</strong><span>原生桌面 · HTTP</span><code>'+esc(data.native.revision)+'</code></a>';
for(const button of document.querySelectorAll("[data-run]")) button.onclick=()=>$("#run").showModal();
for (const [label,cmd] of [
  ["本地检查两个发布版","pnpm install --frozen-lockfile\npnpm run smoke:versions"],
  ["验证 LUI 云机安装","pnpm run smoke:lui"],
  ["运行发布版模型对比","pnpm run setup:versions\npnpm run ne exp versions/"],
  ["运行 LUI 模型评测","pnpm run setup:lui\npnpm run ne exp lui"],
]) {
  const div=document.createElement("div");
  div.innerHTML="<code>"+esc(cmd)+"</code><button>复制</button>";
  const button=div.querySelector("button");
  button.onclick=async()=>{
    try {await navigator.clipboard.writeText(cmd);button.textContent="已复制";}
    catch {window.getSelection().selectAllChildren(div.firstChild);button.textContent="已选中";}
  };
  $("#commands").append(label,div);
}
