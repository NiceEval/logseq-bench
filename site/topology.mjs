import { LogseqLayout } from "./vendor/logseq-layout.js";

// Compute expensive global physics once per public fixture, off the browser's
// main thread. The page viewer uses the same engine for local neighborhoods.
export function topology(atlas){
  const items=[...atlas.pages,...atlas.tags.map(name=>({title:"#"+name,group:"标签",tag:true,outline:[],tasks:[]}))];
  const ids=new Map(items.map((p,i)=>[p.title,String(i)]));
  const groups=new Map();
  const links=[];
  const nodes=items.map((p,i)=>{
    if(!groups.has(p.group))groups.set(p.group,[]);
    groups.get(p.group).push(p);
    const targets=new Set();
    function visit(blocks) {
      for(const n of blocks){
        for (const ref of n.title.matchAll(/\[\[([^\]]+)\]\]/g))targets.add(ref[1]);
        for (const tag of n.tags||[])targets.add("#"+tag);
        if(n.children)visit(n.children);
      }
    }
    visit([...p.outline,...p.tasks]);
    for (const title of targets) {
      if(!ids.has(title))throw new Error("Unknown reference in "+p.title+": "+title);
      if(title!==p.title)links.push({source:String(i),target:ids.get(title)});
    }
    return {id:String(i),kind:p.tag?"tag":p.journal?"journal":"page"};
  });
  const degree=Object.fromEntries(nodes.map(p=>[p.id,0]));
  for(const edge of links){degree[edge.source]++;degree[edge.target]++;}
  // The complete view uses Logseq's cluster forces. Separate sections while
  // solving, but retain all cross-section references in the visible graph.
  const clusters=[...groups].sort((a,b)=>b[1].length-a[1].length);
  const centers=new Map();
  let angle=0;
  const weights=clusters.map(([,list])=>Math.sqrt(list.length));
  const sum=weights.reduce((a,b)=>a+b,0);
  clusters.forEach(([name],i)=>{
    const arc=2*Math.PI*weights[i]/sum;
    centers.set(name,[Math.cos(angle+arc/2)*1950,Math.sin(angle+arc/2)*1450]);
    angle+=arc;
  });
  for(const node of nodes){
    const [x,y]=centers.get(items[node.id].group);
    node["cluster-x"]=x;node["cluster-y"]=y;
  }
  const internal=links.filter(e=>items[e.source].group===items[e.target].group);
  const positions=LogseqLayout.layout(nodes,internal,"all-pages",degree);
  return {
    links: links.map(e=>[+e.source,+e.target]),
    coords: positions.map(n=>[Math.round(n.x),Math.round(n.y),n.radius,n.degree]),
  };
}
