import { supabase } from "@/integrations/supabase/client";
import { approvedC, LEGACY_COST_RATE, simulationCosts } from "./simulation-policy";
import { researchDay, researchSessionClose, shadowExit, type ShadowVariant } from "./simulation-shadow";
import type { TradeBar } from "./virtual-daytrade-exit";

type Market = "B3" | "US";
type Source = "agora" | "historical";
type RecordRow = {
  id: string; asset_id: string; direction: string; decision_status: string; selected_at: string;
  generated_at: string; entry_price: number; stop_price: number | null; target_price: number | null;
  capital: number; gross_result: number | null; estimated_costs: number | null; net_result: number | null;
  status: string; signal_id: string | null; atr: number | null; decisionPrice: number;
  symbol: string | null; ranking_details?: unknown;
};
export type ResearchSummary = { n: number; closed: number; unresolved: number; excluded: number; wins: number; losses: number; gross: number; costs: number; net: number; oldNet: number };
const empty = (): ResearchSummary => ({ n:0, closed:0, unresolved:0, excluded:0, wins:0, losses:0, gross:0, costs:0, net:0, oldNet:0 });
export function costSummary(rows: RecordRow[], market: string): ResearchSummary {
  const s = empty(); s.n = rows.length;
  for (const r of rows) {
    if (r.status !== "closed" || r.gross_result === null) { if(r.status === "open") s.unresolved++; else s.excluded++; continue; }
    const cost = simulationCosts(Number(r.capital), market, r.symbol), gross = Number(r.gross_result), net = gross - cost;
    s.closed++; s.gross += gross; s.costs += cost; s.net += net;
    const legacyNet = object(object(r.ranking_details)["data_correction_20261205"])["legacy_net_result"];
    s.oldNet += typeof legacyNet === "number" ? legacyNet : r.net_result === null ? gross - Number(r.capital) * LEGACY_COST_RATE : Number(r.net_result);
    if (net > 0) s.wins++; else if(net < 0) s.losses++;
  }
  return s;
}
async function paged<T>(fn: (from:number,to:number) => PromiseLike<{data:T[]|null;error:{message:string}|null}>) {
  const rows:T[]=[];
  for(let from=0;;from+=500) { const {data,error}=await fn(from,from+499); if(error) throw new Error(error.message); rows.push(...(data??[])); if((data?.length??0)<500) return rows; }
}
function object(v:unknown): Record<string,unknown> { return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string,unknown> : {}; }
function atrFrom(snapshot:unknown): number|null { const n=Number(object(snapshot)["atr14"]); return Number.isFinite(n)&&n>0?n:null; }
export async function loadSimulationResearch(market:Market, source:Source) {
  const now=Date.now();
  const {data:assets,error:ae}=await supabase.from("assets").select("id,symbol").eq("market",market);
  if(ae) throw ae;
  const ids=(assets??[]).map(a=>a.id);
  const symbols=new Map((assets??[]).map(a=>[a.id,a.symbol]));
  let rows:RecordRow[]=[];
  let originalOutcomes:ResearchSummary|null=null;
  const barsByAsset=new Map<string,TradeBar[]>();
  const runId=market==="US"?"c7a0f9ad-ba63-47f8-bd13-51d0036c2c31":"4623b899-01e0-477e-9d52-f0c0898c19ae";
  const provider=source==="historical"&&market==="US"?"firstrate_csv":market==="US"?"yahoo_finance_us":"yahoo_finance";
  if(source==="agora") {
    const trades=await paged((from,to)=>supabase.from("virtual_portfolio_trades").select("id,asset_id,direction,decision_status,selected_at,generated_at,entry_price,stop_price,target_price,capital,gross_result,estimated_costs,net_result,status,signal_id,ranking_details").eq("portfolio_key",market==="US"?"us_engine_approved":"engine_approved").order("selected_at").order("id").range(from,to));
    const signalIds=[...new Set(trades.map(t=>t.signal_id).filter((id):id is string=>id!==null))];
    const snapshots=new Map<string,{atr:number|null;price:number}>();
    for(let offset=0;offset<signalIds.length;offset+=100) {
      const {data,error}=await supabase.from("signals").select("id,indicators_snapshot,price").in("id",signalIds.slice(offset,offset+100));
      if(error)throw error; for(const s of data??[])snapshots.set(s.id,{atr:atrFrom(s.indicators_snapshot),price:Number(s.price)});
    }
    rows=trades.map(t=>({...t,symbol:symbols.get(t.asset_id)??null,atr:snapshots.get(t.signal_id??"")?.atr??null,decisionPrice:snapshots.get(t.signal_id??"")?.price??Number(t.entry_price)}));
  } else {
    const outcomes=await paged((from,to)=>supabase.from("candidate_outcomes").select("id,asset_id,direction,decision_status,generated_at,entry_price,stop_price,target_price,exit_price,status,details,timeframe").eq("backtest_run_id",runId).eq("episode_role","primary").in("decision_status",["APROVADO","APROVADO COM RESSALVAS"]).order("generated_at").order("id").range(from,to));
    const original=outcomes.map(r=>({id:r.id,asset_id:r.asset_id,symbol:symbols.get(r.asset_id)??null,direction:r.direction,decision_status:r.decision_status,generated_at:r.generated_at,selected_at:r.generated_at,entry_price:Number(r.entry_price),stop_price:r.stop_price,target_price:r.target_price,capital:100,gross_result:r.exit_price===null?null:100/Number(r.entry_price)*(r.direction==="short"?Number(r.entry_price)-Number(r.exit_price):Number(r.exit_price)-Number(r.entry_price)),estimated_costs:null,net_result:null,status:r.status,signal_id:null,atr:atrFrom(object(r.details)["indicators_snapshot"]),decisionPrice:Number(r.entry_price)}));
    originalOutcomes=costSummary(original,market);
    // Reconstruct 15m paper entries only, never rerun or overwrite Engine/outcomes.
    rows=original.filter((_,i)=>outcomes[i]?.timeframe==="15m");
  }
  const first=rows.reduce((p,r)=>r.selected_at<p?r.selected_at:p,new Date(now).toISOString());
  const last=rows.reduce((p,r)=>r.selected_at>p?r.selected_at:p,first);
  // Historical windows never jump from the 2023 imported dataset into live 2026 bars.
  const through=source==="historical"?researchSessionClose(researchDay(Date.parse(last),market),market):new Date(now).toISOString();
  const needed=[...new Set(rows.map(r=>r.asset_id))].filter(id=>ids.includes(id));
  for(const assetId of needed) {
    const bars=await paged((from,to)=>supabase.from("candles").select("ts,open,high,low,close").eq("asset_id",assetId).eq("timeframe","15m").eq("provider",provider).gte("ts",first).lte("ts",through).order("ts").range(from,to));
    barsByAsset.set(assetId,bars.map(b=>({ts:market==="US"?new Date(Date.parse(b.ts)-900_000).toISOString():b.ts,open:Number(b.open),high:Number(b.high),low:Number(b.low),close:Number(b.close)})).filter(b=>Date.parse(b.ts)+900_000<=now));
  }
  let skippedEntries=0;
  if(source==="historical") {
    const occupied=new Set<string>(); const rebuilt:RecordRow[]=[];
    for(const r of rows) {
      const day=researchDay(Date.parse(r.generated_at),market), key=`${day}|${r.asset_id}`;
      if(occupied.has(key)||r.stop_price===null||r.target_price===null)continue;
      const bars=barsByAsset.get(r.asset_id)??[];
      const decisionEnd=Date.parse(r.generated_at)+(market==="US"?0:900_000);
      const quote=bars.find(b=>Date.parse(b.ts)+900_000>decisionEnd);
      const closeAt=researchSessionClose(day,market);
      if(!quote||researchDay(Date.parse(quote.ts),market)!==day||Date.parse(quote.ts)+900_000>=Date.parse(closeAt)-1800_000){skippedEntries++;continue;}
      const valid=r.direction==="short"?Number(r.target_price)<quote.close&&quote.close<Number(r.stop_price):Number(r.stop_price)<quote.close&&quote.close<Number(r.target_price);
      if(!valid){skippedEntries++;continue;}
      occupied.add(key);
      const selectedAt=new Date(Date.parse(quote.ts)+900_000).toISOString();
      const post=bars.filter(b=>Date.parse(b.ts)>=Date.parse(selectedAt));
      const base=shadowExit({bars:post,direction:r.direction==="short"?"short":"long",entry:quote.close,decisionPrice:r.decisionPrice,stop:Number(r.stop_price),target:Number(r.target_price),atr:r.atr,closeAt,capital:100,market,symbol:r.symbol},"daytrade");
      rebuilt.push({...r,selected_at:selectedAt,entry_price:quote.close,status:base.status==="closed"?"closed":"open",gross_result:base.net===null?null:base.net+simulationCosts(100,market,r.symbol),net_result:null});
    }
    rows=rebuilt;
  }
  const full=rows.filter(r=>approvedC(r.decision_status));
  const variants:ShadowVariant[]=["daytrade","target_2atr","swing"];
  const shadow=variants.map(variant=>{
    const stats=empty();stats.n=full.length;
    for(const r of full) {
      if(r.status==="cancelled"||r.stop_price===null||r.target_price===null){stats.excluded++;continue;}
      const post=(barsByAsset.get(r.asset_id)??[]).filter(b=>Date.parse(b.ts)>=Math.ceil(Date.parse(r.selected_at)/900_000)*900_000);
      const result=shadowExit({bars:post,direction:r.direction==="short"?"short":"long",entry:Number(r.entry_price),decisionPrice:r.decisionPrice,stop:Number(r.stop_price),target:Number(r.target_price),atr:r.atr,closeAt:researchSessionClose(researchDay(Date.parse(r.selected_at),market),market),capital:Number(r.capital),market,symbol:r.symbol},variant);
      if(result.status==="unresolved")stats.unresolved++;else if(result.net===null)stats.excluded++;else{stats.closed++;stats.net+=result.net;const cost=simulationCosts(Number(r.capital),market,r.symbol);stats.costs+=cost;stats.gross+=result.net+cost;if(result.net>0)stats.wins++;else if(result.net<0)stats.losses++;}
    }
    return {variant,stats};
  });
  // Paired closed subset avoids comparing a closed daytrade against censored swing.
  const paired=variants.map(variant=>({variant,stats:empty()})); let pairedN=0;
  for(const r of full) {
    if(r.status==="cancelled"||r.stop_price===null||r.target_price===null)continue;
    const input={bars:(barsByAsset.get(r.asset_id)??[]).filter(b=>Date.parse(b.ts)>=Math.ceil(Date.parse(r.selected_at)/900_000)*900_000),direction:r.direction==="short"?"short" as const:"long" as const,entry:Number(r.entry_price),decisionPrice:r.decisionPrice,stop:Number(r.stop_price),target:Number(r.target_price),atr:r.atr,closeAt:researchSessionClose(researchDay(Date.parse(r.selected_at),market),market),capital:Number(r.capital),market,symbol:r.symbol};
    const results=variants.map(v=>shadowExit(input,v)); if(results.some(r=>r.status!=="closed"))continue; pairedN++;
    results.forEach((result,i)=>{const stats=paired[i]?.stats;if(!stats||result.net===null)return;stats.n++;stats.closed++;stats.net+=result.net;const cost=simulationCosts(Number(r.capital),market,r.symbol);stats.costs+=cost;stats.gross+=result.net+cost;if(result.net>0)stats.wins++;else if(result.net<0)stats.losses++;});
  }
  return { market,source,first,last,through,skippedEntries,runId:source==="historical"?runId:null,all:costSummary(rows,market),full:costSummary(full,market),originalOutcomes,shadow,paired,pairedN,computedAt:new Date(now).toISOString() };
}