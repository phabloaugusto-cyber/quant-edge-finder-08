import { createFileRoute } from "@tanstack/react-router";
import { authorizeCron } from "@/lib/cron-guard";
export const Route=createFileRoute("/api/public/cron/us-execution")({server:{handlers:{POST:async({request})=>{
  const denied=await authorizeCron(request);if(denied)return denied;
  try{const {runAlpacaExecution}=await import("@/lib/us-research/alpaca.server");return Response.json({ok:true,...await runAlpacaExecution()});}
  catch(e){return Response.json({ok:false,error:e instanceof Error?e.message:"Falha no acompanhamento Alpaca"},{status:502});}
}}}});