import { test, expect } from "bun:test";
import { testEnv } from "./d1.ts";
import worker from "../worker/index.ts";
import { demoStats } from "../site/demo.ts";
import { recapId } from "../src/shared/recap.ts";
import { metrics, best, percentile } from "../src/shared/rankings.ts";
import { payload } from "../src/cli/share.ts";
import { FLAGS, flagAt, flagLine } from "../site/flags.ts";
import { regions } from "../site/world.ts";
import { Collector, merge } from "../src/cli/collector.ts";

test("one prompt counts once for each habit, even after merging partial logs", () => {
  const a=new Collector(0,100), b=new Collector(0,100);
  a.prompt("codex",1,"Gracias gracias, por favor. Perdón perdón");
  b.prompt("codex",3,"shit shit");
  const matches=merge(a.d,b.d).matches;
  expect(matches).toEqual({ polite:1,rage:1,sorry:1 });
  const s=demoStats();
  s.matches=matches;
  s.totals.prompts=100;
  const body=payload(s,"fake");
  expect(body.habits).toMatchObject({polite:1,rage:1,sorry:1});
  expect(JSON.stringify(body)).not.toMatch(/gracias|perdón|shit|hours|weekdays|project|city|words/i);
});

function fixture() {
  const { env,sqlite }=testEnv();
  const api=async(path:string,body?:unknown,country="ES",method=body?"POST":"GET",headers={})=>{
    const req=new Request("https://test/"+path,{method,headers:{"content-type":"application/json",...headers},body:JSON.stringify(body)});
    Object.defineProperty(req,"cf",{value:{country}});
    return worker.fetch(req,env);
  };
  const submit=async(i:number,extra={},country="ES")=>{
    const res=await api("api/v1/share",{
      ...payload(demoStats(),"user"+i),tokens:i*1e6,prompts:100,activeDays:10,streak:8,lines:100,
      agents:[{id:"claude",tokens:1e5*i},{id:"codex",tokens:9e5*i}],
      habits:{polite:i,night:10,early:5,weekend:25,stops:6,rage:2,sorry:3,again:7,marathon:90},delegators:55,...extra,
    },country);
    expect(res.status).toBe(200);
    return await res.json() as any;
  };
  const board=async(query="")=>{
    const res=await api("api/v1/rankings?year=2026&"+query);
    expect(res.status).toBe(200);
    return await res.json() as any;
  };
  return {api,sqlite,submit,board};
}

test("all boards respect scope, eligibility, direction, ties, sample size and medians",async()=>{
  const {submit,board,api}=fixture();
  for(let i=1;i<=29;i++) await submit(i);
  expect((await board()).board).toEqual([]);
  const me=await submit(30);
  expect(me.ranks).toHaveLength(metrics.length);
  expect(me.personality).toBe(30);
  expect(me.ranks.find((p:any)=>p.metric==="minimal")).toMatchObject({position:1,local:1,total:30});
  expect(percentile(best(me)[0])).toBe("Top 3.4%");
  expect(me.ranks.find((p:any)=>p.metric==="night")).toMatchObject({ties:30,position:1});
  for(const metric of metrics) {
    const data=await board("country=ES&metric="+metric);
    expect(data.eligible).toBe(30);
    expect(data.board.length).toBe(20);
    expect(data.board[0].position).toBe(1);
    expect(Object.keys(data.board[0]).sort()).toEqual(["position","value"]);
  }
  const main=await board();
  expect(main.countries[0]).toMatchObject({people:30,median:15.5e6,mean:15.5e6,total:465e6,peak:30e6});
  expect(main.agents.find((a:any)=>a.id==="claude").median).toBe(1550000);
  expect(main.pairs).toEqual([{a:"claude",b:"codex",people:30}]);
  expect(main.averages).toMatchObject({tokens:15.5e6,prompts:100,activeDays:10,streak:8,lines:100,agents:2,polite:15.5,rage:2,marathon:90});
  expect(main.medianTokens).toBe(15.5e6);
  expect(main.winners).toEqual({ES:"codex"});
  expect((await board("agent=claude")).countries[0].median).toBe(1550000);
  expect((await board("metric=minimal")).board[0].value).toBeCloseTo(3.333,3);
  expect((await board("metric=polite")).countries[0].median).toBe(15.5);
  await submit(1,{prompts:99,activeDays:6});
  expect((await board("metric=polite")).board).toEqual([]);
  // 29 people still qualify for the habits: too few for an average, and the rest keep theirs
  expect(Object.keys((await board()).averages)).not.toContain("polite");
  expect((await board()).averages.prompts).toBeCloseTo(99.97,2);
  expect((await board("metric=minimal")).countries).toEqual([]);
  expect((await board("metric=marathon")).board).toHaveLength(20);
  await submit(31,{},"FR");
  expect((await board("country=FR")).people).toBe(0);
  expect((await board("country=FR")).agents).toEqual([]);
  expect((await board("country=FR")).pairs).toEqual([]);
  for(const bad of ["metric=constructor","metric=__proto__","agent=unknown","country=Spain","year=1890"])
    expect((await api("api/v1/rankings?"+bad)).status).toBe(400);
});

test("small countries show their leading agent and tokens, and nothing else",async()=>{
  const {submit,board}=fixture();
  const claude={agents:[{id:"claude",tokens:1e5}]};
  await submit(1,claude,"AD");
  await submit(2,claude,"XX"); // no country
  for(let i=3;i<=5;i++) await submit(i,i===5?{}:claude,"UY");
  for(let i=6;i<=35;i++) await submit(i,i%2?claude:{agents:[{id:"codex",tokens:9e5}]},"MX");
  const main=await board();
  expect(main.winners).toEqual({AD:"claude",UY:"claude",MX:"codex"}); // by people; MX is a tie, by tokens
  expect(main.countries.map((c:any)=>c.id)).toEqual(["MX","UY","AD"]);
  expect(main.countries[1]).toEqual({id:"UY",total:12e6,mean:4e6}); // not how many, the median nor the peak
  for(const query of ["metric=cost","metric=rage","agent=claude"]) expect((await board(query)).countries.filter((c:any)=>c.id!=="MX")).toEqual([]);
  expect(main.titles[0].people).toBe(35);
  for(const id of ["AD","UY"]) expect(await board("country="+id)).toMatchObject({people:0,tokens:0,eligible:0,averages:{},medianTokens:0,board:[],agents:[],pairs:[],titles:[]});
});

test("linking proves both keys, restricts visibility, and revokes in either direction",async()=>{
  const {submit,board,api,sqlite}=fixture();
  for(let i=1;i<=30;i++) await submit(i);
  const s=demoStats(), key="a".repeat(64), uuid=await recapId(key);
  const ranking=payload(s,"user30").id;
  const write=(credential:string,secret=key,method="PUT")=>api("api/v1/recaps/"+uuid,method==="PUT"?s:undefined,"ES",method,{
    authorization:"Bearer "+secret,"x-yearin-ranking":credential,
  });
  const page=async()=>await (await api("r/"+uuid)).text();
  await write("c".repeat(64));
  expect(await page()).not.toContain('"global"');
  expect((await write(ranking,"b".repeat(64))).status).toBe(403);
  expect((await board()).board[0].uuid).toBeUndefined();
  expect(await (await write(ranking)).json()).toEqual({uuid,linked:true});
  expect((await board()).board[0].uuid).toBe(uuid);
  expect((await write(ranking,"b".repeat(64),"DELETE")).status).toBe(403);
  expect((await board()).board[0].uuid).toBe(uuid);
  for(const scope of ["metric=cost","country=ES","metric=night"]) expect(JSON.stringify(await board(scope))).not.toContain(uuid);
  const html=await page();
  expect(html).toContain('"global"');
  expect(html).toContain('Top 3.4%');
  expect(html).not.toMatch(/"country"|"metric":"(cost|night|rage)"|owner_hash/);
  expect((await api("r/"+uuid+"/og.png")).status).toBe(200);
  await submit(30);
  expect(await page()).not.toContain('"global"');
  await write(ranking);
  await write(ranking,key,"DELETE");
  expect((await board()).board[0].uuid).toBeUndefined();
  await write(ranking);
  await api("api/v1/share",{id:ranking,year:2026},"ES","DELETE");
  expect(await page()).not.toContain('"global"');
  expect(sqlite.query("select count(*) n from ranking_links").get()).toEqual({n:0});
  expect(sqlite.query("select count(*) n from extras").get()).toEqual({n:29});
  expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
});

test("every flag belongs to a country on the map and is a rectangle of known colors",()=>{
  for(const [id,flag] of Object.entries(FLAGS)) {
    expect(regions).toContain(id);
    expect(new Set(flag.split("/").map(r=>r.length)).size).toBe(1);
    expect(flag).toMatch(/^[rmoygbswk/]+$/);
  }
  expect(flagLine("ES")).toEqual([flagAt("ES",0,0),flagAt("ES",0,.4),flagAt("ES",0,.6),flagAt("ES",0,1)]);
  expect(flagLine("MX")).toEqual([flagAt("MX",0,0),flagAt("MX",.5,0),flagAt("MX",1,0)]);
});
