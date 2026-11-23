export type ExecutionQuote = { bid:number; ask:number; at:string; receivedAt:string };
export function validExecutionQuote(q:ExecutionQuote,now:number){
  return Number.isFinite(q.bid)&&Number.isFinite(q.ask)&&q.bid>0&&q.ask>=q.bid
    &&Date.parse(q.at)<=now&&now-Date.parse(q.at)<=120_000&&Date.parse(q.receivedAt)<=now;
}
export function executionEntryPrice(q:ExecutionQuote,direction:string){return direction==="short"?q.bid:q.ask;}
export function executionExitPrice(q:ExecutionQuote,direction:string){return direction==="short"?q.ask:q.bid;}