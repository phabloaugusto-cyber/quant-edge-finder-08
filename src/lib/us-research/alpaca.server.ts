import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { usClock } from "./live-policy";
import { validExecutionQuote, executionExitPrice } from "./execution-policy";
import { simulationCosts } from "../simulation-policy";
import { researchSessionClose } from "../simulation-shadow";
export async function receiveAlpacaQuotes(now=Date.now()) {
  const key=process.env['ALPACA_API_KEY_ID'],secret=process.env['ALPACA_API_SECRET_KEY'];
  if(!key||!secret)return {configured:false,received:0};
  const response=await fetch("https://data.alpaca.markets/v2/stocks/quotes/latest?symbols=SPY,QQQ&feed=iex",{headers:{"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret},signal:AbortSignal.timeout(15_000)});
  if(!response.ok)throw new Error(`Alpaca recusou a consulta de preços (HTTP ${response.status}); nenhuma ordem foi enviada.`);
  const payload=await response.json() as {quotes?:Record<string,{bp:number;ap:number;t:string}>};
  const {data:assets,error}=await supabaseAdmin.from("assets").select("id,symbol").eq("market","US").in("symbol",["SPY","QQQ"]);
  if(error)throw error;
  const quotes=(assets??[]).flatMap(asset=>{
    const q=payload.quotes?.[asset.symbol]; if(!q)return [];
    const p=usClock(Date.parse(q.t));
    const observed={bid:Number(q.bp),ask:Number(q.ap),at:q.t,receivedAt:new Date(now).toISOString()};
    if(!validExecutionQuote(observed,now)||p.weekday==="Sat"||p.weekday==="Sun"||p.minute<570||p.minute>960)return [];
    return [{asset_id:asset.id,bid:observed.bid,ask:observed.ask,quote_at:q.t,received_at:observed.receivedAt,source:"alpaca_iex"}];
  });
  if(quotes.length){const {error:writeError}=await supabaseAdmin.from("us_execution_quotes").upsert(quotes,{onConflict:"asset_id,quote_at",ignoreDuplicates:true});if(writeError)throw writeError;}
  return {configured:true,received:quotes.length};
}
export async function settleAlpacaPositions(now=Date.now()){
  const {data:open,error}=await supabaseAdmin.from("virtual_portfolio_trades").select("id,asset_id,selected_at,direction,entry_price,stop_price,target_price,capital,quantity,ranking_details").eq("portfolio_key","us_engine_approved").eq("status","open");
  if(error)throw error;let closed=0;
  for(const trade of open??[]){
    const details=trade.ranking_details&&typeof trade.ranking_details==="object"&&!Array.isArray(trade.ranking_details)?trade.ranking_details:{};
    if(details["execution_source"]!=="alpaca_iex")continue;
    if(trade.stop_price===null||trade.target_price===null)continue;
    const entry=Number(trade.entry_price),risk=Math.abs(entry-Number(trade.stop_price)),long=trade.direction==="long";
    if(risk<=0)continue;
    const {data:quotes,error:qe}=await supabaseAdmin.from("us_execution_quotes").select("bid,ask,quote_at,received_at").eq("asset_id",trade.asset_id).gte("quote_at",trade.selected_at).lte("received_at",new Date(now).toISOString()).order("quote_at").limit(1000);
    if(qe)throw qe;
    let activeStop=Number(trade.stop_price),trailing=false;
    const closeAt=researchSessionClose(usClock(Date.parse(trade.selected_at)).day,"US");
    for(const q of quotes??[]){
      const price=executionExitPrice({bid:Number(q.bid),ask:Number(q.ask),at:q.quote_at,receivedAt:q.received_at},trade.direction);
      let reason:string|null=null,exit=price;
      if(long?price<=activeStop:price>=activeStop)reason=trailing?"proteção progressiva · preço observado":"stop · preço observado";
      else if(long?price>=Number(trade.target_price):price<=Number(trade.target_price)){reason="alvo · preço observado";exit=Number(trade.target_price);}
      else if(Date.parse(q.quote_at)>=Date.parse(closeAt))reason="fim do pregão · preço observado";
      if(reason){
        const gross=Number(trade.quantity)*(long?exit-entry:entry-exit),costs=simulationCosts(Number(trade.capital),"US"),net=gross-costs;
        const {data:updated,error:ue}=await supabaseAdmin.from("virtual_portfolio_trades").update({status:"closed",closed_at:q.received_at,exit_price:exit,gross_result:gross,estimated_costs:costs,net_result:net,final_value:Number(trade.capital)+net,result_r:(long?exit-entry:entry-exit)/risk,outcome:net>0?"win":net<0?"loss":"neutral",ranking_details:{...details,exit_reason:reason,exit_quote_at:q.quote_at,execution_polling:"1 minuto; IEX parcial; execução indicativa"}}).eq("id",trade.id).eq("status","open").select("id");
        if(ue)throw ue;if(updated?.length)closed++;break;
      }
      const favorable=long?price-entry:entry-price;
      if(favorable>=risk){activeStop=long?Math.max(activeStop,price-risk):Math.min(activeStop,price+risk);trailing=true;}
    }
    // If IEX has no exact closing quote, preserve automatic daytrade exit from
    // the received closed 15m regular-session candle, explicitly audited as fallback.
    if(now>=Date.parse(closeAt)){
      const {data:stillOpen}=await supabaseAdmin.from("virtual_portfolio_trades").select("status").eq("id",trade.id).maybeSingle();
      if(stillOpen?.status!=="open")continue;
      const {data:final}=await supabaseAdmin.from("candles").select("close,ingested_at").eq("asset_id",trade.asset_id).eq("timeframe","15m").eq("ts",closeAt).lte("ingested_at",new Date(now).toISOString()).maybeSingle();
      if(!final)continue;
      const exit=Number(final.close),gross=Number(trade.quantity)*(long?exit-entry:entry-exit),costs=simulationCosts(Number(trade.capital),"US"),net=gross-costs;
      const {data:updated,error:ue}=await supabaseAdmin.from("virtual_portfolio_trades").update({status:"closed",closed_at:new Date(now).toISOString(),exit_price:exit,gross_result:gross,estimated_costs:costs,net_result:net,final_value:Number(trade.capital)+net,result_r:(long?exit-entry:entry-exit)/risk,outcome:net>0?"win":net<0?"loss":"neutral",ranking_details:{...details,exit_reason:"fim do pregão · fallback candle 15m atrasado",exit_quote_at:closeAt}}).eq("id",trade.id).eq("status","open").select("id");
      if(ue)throw ue;if(updated?.length)closed++;
    }
  }
  return {closed};
}
export async function runAlpacaExecution(now=Date.now()){
  const clock=usClock(now);
  if(clock.weekday==="Sat"||clock.weekday==="Sun"||clock.minute<570||clock.minute>990)return {received:0,closed:0,selected:0,outsideSession:true};
  const ingestion=await receiveAlpacaQuotes(now),settled=await settleAlpacaPositions(now);
  const {data:run,error}=await supabaseAdmin.from("analysis_runs").select("id").eq("trigger","us_cron").eq("status","success").order("started_at",{ascending:false}).limit(1).maybeSingle();
  if(error)throw error;
  const {selectUsTrades}=await import("./live.server");
  const selection=await selectUsTrades(run?.id??null,now);
  return {...ingestion,...settled,...selection};
}