import { grid, regions } from "./world.ts";
import { MAP_CELL, MAP_HEIGHT, MAP_WIDTH, agentName as name, agentOptions, metricOptions, option, yearOptions } from "./rankings-options.ts";
import { compact, countryName, int, escHTML as esc } from "../src/shared/format.ts";
import { AGENT_IDS } from "../src/shared/known.ts";
import { ARCHETYPE_RULES } from "../src/shared/archetypes.ts";
import { METRICS, relative, habits, score, type Metric } from "../src/shared/rankings.ts";

type Cell = { id:string; people:number; total:number; median:number; mean:number; peak:number };
export type Board = {
  people:number; tokens:number; eligible:number;
  board:{ position:number; value:number; uuid?:string }[];
  winners:Record<string,string>; countries:Cell[]; agents:Cell[];
  pairs:{ a:string; b:string; people:number }[]; titles:{ id:string; people:number }[];
};

const $ = (id:string) => document.getElementById(id)!;
const select = (id:string) => $(id) as HTMLSelectElement;
const year = select("year"), region = select("region"), metric = select("metric"), order = select("order"), agent = select("agent");
const params = new URLSearchParams(location.search);
const share = (v:number,n:number) => n ? +(100*v/n).toFixed(1)+"%" : "—";
const now = new Date().getFullYear();
// the build already wrote these options into the page; written again in case the year turned since
year.innerHTML = yearOptions(now);
if (Array.from(year.options).some(o=>o.value===params.get("year"))) year.value = params.get("year")!;
metric.innerHTML = metricOptions();
agent.innerHTML = agentOptions();
if (Object.hasOwn(METRICS,params.get("metric") ?? "")) metric.value = params.get("metric")!;
let country = /^[A-Z]{2}$/.test(params.get("country") ?? "") ? params.get("country")! : "";
let demo = params.get("sample")==="1", tab="people", view="people";
let data: Board;
const colors = ["#c2f542","#b99aff","#ff926c","#46deff","#ff82c6","#f6d364","#88e6b6","#8caaff","#ee6363","#b2bcbf",
  "#3ad7ac","#ec9fff","#f88643","#f3fa84","#669dfc","#fec1b0","#886ce0","#ce5e98","#e9eeee","#9fd470"];
const tint = (id:string) => colors[AGENT_IDS.indexOf(id)] || "#34343c";
const canvas = document.querySelector("canvas")!, c = canvas.getContext("2d")!;
const w = grid[0].length, h = grid.length;
canvas.width=MAP_WIDTH;
canvas.height=MAP_HEIGHT;
const cells = grid.map(row=>Array.from(row,ch=>regions[ch.charCodeAt(0)-256] || ""));
function map(hover="") {
  c.clearRect(0,0,canvas.width,canvas.height);
  cells.forEach((row,y)=>row.forEach((id,x)=>{
    if (!id) return;
    c.fillStyle = id===hover || id===country ? "#fff" : tint(data?.winners[id]);
    c.fillRect(x*MAP_CELL,y*MAP_CELL,MAP_CELL-1,MAP_CELL-1);
  }));
  const id = hover || country;
  $("hint").textContent = id ? countryName(id)+" · "+(data?.winners[id] ? name(data.winners[id]) : "Waiting for participants") : "Select a country on the map to explore its rankings.";
}
function hit(e:MouseEvent) {
  const box=canvas.getBoundingClientRect();
  return cells[Math.floor((e.clientY-box.top)*h/box.height)]?.[Math.floor((e.clientX-box.left)*w/box.width)] || "";
}
let hovered="";
canvas.onmousemove=e=>{
  const id=hit(e);
  if(id===hovered) return;
  hovered=id;
  canvas.style.cursor=data?.winners[id] ? "pointer":"default";
  map(id);
};
canvas.onmouseleave=()=>{hovered="";map();};
canvas.onclick=e=>{ const id=hit(e); if(data?.winners[id]) setRegion(id===country?"":id); };
function setRegion(code:string) { country=code; load(); }

const empty = '<div class="empty">This group opens at 30 participants.</div>';
function battle() {
  const rows = view==="pairs" ? data.pairs.map(p=>({ label:name(p.a)+" + "+name(p.b), value:p.people, id:p.a })) :
    data.agents.map(a=>({ label:name(a.id),value:a[view as "people"|"total"|"median"],id:a.id }));
  rows.sort((a,b)=>b.value-a.value);
  const median=view==="median", base=view==="total"?data.tokens:data.people;
  $("battle").innerHTML=rows.map(({label,value,id})=>`<div class="row"><div class="name">${esc(label)}
    <div class="bar"><i style="background:${tint(id)};width:${Math.min(100,100*value/(median?rows[0].value||1:base||1))}%"></i></div></div>
    ${median?"":`<small>${compact(value)}</small>`}<strong style="color:${tint(id)}">${median?compact(value):share(value,base)}</strong></div>`).join("")||empty;
  $("basis").textContent=median?"Median tokens per user of each agent.":view==="total"?"Share of all tokens, including cache.":"Share of participants. People can use multiple agents.";
}
function list() {
  const m=metric.value as Metric;
  const desc=$("description");
  let rows:string[]=[];
  const row=(i:number,label:string,v:string,other="")=>`<div class="row"><span class="num">${i}</span><div class="name">${label}</div><small>${other}</small><strong>${v}</strong></div>`;
  if (tab==="people") {
    desc.textContent=METRICS[m][1]+" · "+(data.eligible ? int(data.eligible)+" eligible" : "Waiting for more participants")+
      (relative(m)?" · 100 prompts and 7 active days minimum":"")+(m==="minimal"?" · 1M tokens minimum":"")+
      (habits.includes(m)?" · Local estimates":"");
    rows=data.board.map(x=>row(x.position,x.uuid && /^[0-9a-f-]{36}$/.test(x.uuid)?`<a href="/r/${x.uuid}">View recap ↗</a>`:"Anonymous",score(m,x.value)));
  } else if(tab==="countries") {
    const field=order.value as "total"|"median"|"mean"|"peak"|"people";
    const byAgent=!!agent.value;
    desc.textContent=(byAgent?name(agent.value)+(field==="people"?" · Users":" · Tokens"):METRICS[m][1])+" · All qualifying countries";
    const sorted=data.countries.slice().sort((a,b)=>(b[field]-a[field])*(m==="minimal"&&!byAgent?-1:1));
    let rank=0;
    rows=sorted.map((r,i)=>{
      if (!i || r[field]!==sorted[i-1][field]) rank=i+1;
      return row(rank,`<button data-code="${esc(r.id)}">${esc(countryName(r.id))} ↗</button>`,field==="people"?int(r.people):score(byAgent?"tokens":m,r[field]),field==="people"?"users":int(r.people)+" people");
    });
  } else {
    desc.textContent="Share of participants with each AI personality.";
    rows=data.titles.map((r,i)=>row(i+1,esc(ARCHETYPE_RULES.find(t=>t.id===r.id)?.shortName || r.id),share(r.people,data.people),int(r.people)));
  }
  $("list").innerHTML=rows.join("")||empty;
  $("list").scrollTop=0;
}
function controls() {
  const m=metric.value as Metric;
  agent.hidden=order.hidden=tab!=="countries";
  metric.hidden=tab==="titles" || (tab==="countries" && !!agent.value);
  const fields: Record<string,string> = { median:"Median",mean:"Mean",peak:"Highest" };
  if(agent.value || (!relative(m) && m!=="marathon")) fields.total="Total";
  if(agent.value) fields.people="Users";
  const prev = order.value;
  order.innerHTML=Object.entries(fields).map(([v,label])=>option(v,label)).join("");
  if(Object.hasOwn(fields,prev)) order.value=prev;
}
function switchTab(key:string) {
  tab=key;
  for(const b of $("tab").querySelectorAll("button")) b.setAttribute("aria-pressed",String(key===b.dataset.key));
  const reset = tab!=="countries" && !!agent.value;
  if(reset) agent.value="";
  if(reset || !data) load();
  else { controls(); list(); }
}
$("list").onclick=e=>{
  const code=(e.target as HTMLElement).dataset.code;
  if(code) { country=code;switchTab("people");window.scrollTo(0,0); }
};
for (const el of $("tab").querySelectorAll("button")) el.onclick=()=>switchTab(el.dataset.key!);
for (const el of $("view").querySelectorAll("button")) el.onclick=()=>{
  view=el.dataset.key!;
  for(const b of $("view").querySelectorAll("button")) b.setAttribute("aria-pressed",String(el===b));
  if(data) battle();
};
year.onchange=()=>setRegion("");
region.onchange=()=>{country=region.value; if(tab==="countries") switchTab("people"); else load();};
agent.onchange=metric.onchange=()=>load();
order.onchange=()=>{if(data)list();};
$("sample").onclick=()=>{demo=!demo;setRegion("");};
let request:AbortController;
async function load() {
  controls();
  request?.abort();
  const controller=request=new AbortController();
  const query=new URLSearchParams({year:year.value,metric:metric.value});
  if(country) query.set("country",country);
  if(agent.value) query.set("agent",agent.value);
  const url = "?"+query+(demo?"&sample=1":"");
  history.replaceState(null,"",url);
  $("sample").setAttribute("aria-pressed",String(demo));
  $("sample").textContent=demo?"Show live":"Sample data";
  $("status").textContent="Loading rankings…";
  $("list").innerHTML=$("battle").innerHTML=$("legend").innerHTML=$("basis").innerHTML="";
  c.clearRect(0,0,canvas.width,canvas.height);
  try {
    const board:Board=demo ? (await import("./sample-rankings.ts")).sample(+year.value,country,metric.value as Metric,agent.value) :
      await fetch("/api/v1/rankings?"+query,{signal:controller.signal}).then(r=>{if(!r.ok) throw Error();return r.json();});
    if(controller.signal.aborted) return;
    data=board;
    const ids=[...new Set([...Object.keys(data.winners),...data.countries.map(r=>r.id),...(country?[country]:[])])].sort((a,b)=>countryName(a).localeCompare(countryName(b)));
    region.innerHTML=option("","Worldwide")+ids.map(id=>option(id,countryName(id))).join("");
    region.value=country;
    $("status").innerHTML=(demo?'<span class="sample">Sample data</span>':"")+(data.people?
      `<span><b>${int(data.people)}</b> participants</span> · <span><b>${compact(data.tokens)}</b> tokens</span> · ${country?esc(countryName(country)):"Worldwide"}`:
      'Rankings open at 30 participants. <a href="/">Join with <b>npx yearin.ai</b> ↗</a>');
    $("legend").innerHTML=Array.from(new Set(Object.values(data.winners))).map(id=>`<span><i style="background:${tint(id)}"></i>${esc(name(id))}</span>`).join("");
    map();battle();list();
  } catch {
    if(controller.signal.aborted) return;
    $("status").textContent="Rankings are unavailable. Try again or explore sample data.";
    $("legend").innerHTML=$("list").innerHTML=$("battle").innerHTML=$("basis").innerHTML=$("description").innerHTML="";
    data={winners:{},board:[],agents:[],countries:[],pairs:[],titles:[],people:0,tokens:0,eligible:0};
    map();
  }
}
map();
load();
