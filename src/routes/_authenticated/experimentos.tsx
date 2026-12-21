import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { loadSimulationResearch, type ResearchSummary } from "@/lib/simulation-research";
const options=(market:"B3"|"US",source:"agora"|"historical")=>queryOptions({queryKey:["simulation-research",market,source],queryFn:()=>loadSimulationResearch(market,source),staleTime:60_000});
export const Route=createFileRoute("/_authenticated/experimentos")({
  head:()=>({meta:[{title:"Custos e testes paralelos — Quant Terminal"},{name:"description",content:"Reavaliação de custos da carteira C e testes paralelos de saídas, separados das decisões congeladas."},{property:"og:title",content:"Custos e testes paralelos — Quant Terminal"},{property:"og:description",content:"Compare custos antigos e novos e saídas alternativas em B3 e US, sem apagar o histórico."},{property:"og:type",content:"website"},{name:"twitter:card",content:"summary_large_image"}]}),
  loader:({context})=>context.queryClient.ensureQueryData(options("US","agora")),component:Experiments,
});
const names={daytrade:"Day trade original",target_2atr:"Day trade · alvo 2 ATR",swing:"Swing · sem zeragem diária"};
function Experiments(){
  const [market,setMarket]=useState<"US"|"B3">("US"),[source,setSource]=useState<"agora"|"historical">("agora");
  const {data,isPending,error}=useQuery(options(market,source));
  const money=(n:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:market==="US"?"USD":"BRL"}).format(n);
  return <AppShell><PageHeader title="Custos e testes paralelos" subtitle="Carteira C · simulação indicativa · Engine 1.0 preservado"/>
    <div className="mb-6 flex flex-wrap gap-3"><Tabs value={market} onValueChange={v=>setMarket(v==="B3"?"B3":"US")}><TabsList><TabsTrigger value="US">EUA</TabsTrigger><TabsTrigger value="B3">B3</TabsTrigger></TabsList></Tabs><Tabs value={source} onValueChange={v=>setSource(v==="historical"?"historical":"agora")}><TabsList><TabsTrigger value="agora">Registros do Agora</TabsTrigger><TabsTrigger value="historical">Histórico gravado</TabsTrigger></TabsList></Tabs></div>
    <p className="mb-5 text-sm text-muted-foreground">Custos estimados na ida e volta: B3 0,252% (25,2 bps) · EUA: SPY 1,95 bps · QQQ 2,36 bps. Sem impostos ou taxas de corretora verificadas. Reduzir a premissa de custo não comprova execução nem vantagem do algoritmo.</p>
    {isPending&&<p role="status">Calculando os registros completos…</p>}{error&&<p role="alert" className="text-destructive">{error instanceof Error?error.message:"Falha ao consultar os registros"}</p>}
    {data&&<>
      <h2 className="mb-3 text-lg font-semibold">Mesmas operações, custos atualizados</h2>
      <Table money={money} rows={[{label:source==="agora"?"Todas as operações gravadas da C":"Reconstrução day trade · duas aprovações",stats:data.all},{label:"Recorte: somente Aprovado",stats:data.full}]} original/>
      <p className="my-4 text-sm text-muted-foreground">O recorte Aprovado não apaga as demais operações nem simula reinvestimento. Novas entradas da C aceitam somente Aprovado. “Observar” eventualmente gravado no passado permanece no total e na auditoria.</p>
      {source==="historical"&&<><h2 className="mb-3 mt-7 text-lg font-semibold">Desfechos originais do Engine · não são day trade</h2>{data.originalOutcomes&&<Table money={money} rows={[{label:"Aprovações independentes · todas as séries",stats:data.originalOutcomes}]} original/>}<p className="my-4 text-sm text-muted-foreground">Leitura paginada do teste gravado. A reconstrução acima usa apenas 15m, primeiro fechamento posterior à decisão, uma entrada por ativo no dia e nenhuma informação futura na seleção. É uma reconstrução nova, não a reprodução exata de relatórios antigos que não foram salvos. Entradas descartadas por ausência de preço, horário ou níveis incompatíveis: {data.skippedEntries}. Sem novo cálculo do Engine.</p></>}
      <h2 className="mb-3 mt-7 text-lg font-semibold">Shadow · saídas em paralelo, somente Aprovado</h2>
      <Table money={money} rows={data.shadow.map(r=>({label:names[r.variant],stats:r.stats}))}/>
      <p className="my-4 text-sm text-muted-foreground">Mesmas entradas e stops originais. Alvo 2 ATR usa o ATR e o preço da decisão gravados; com entrada deslocada, a relação risco/retorno pode diferir de 1:1,33. Swing mantém alvo original e proteção a partir de +1R, mas não encerra no fim do dia. Nenhuma regra do Agora foi substituída.</p>
      <h2 className="mb-3 mt-7 text-lg font-semibold">Comparação pareada · {data.pairedN} entradas concluídas nos três cenários</h2>
      <Table money={money} rows={data.paired.map(r=>({label:names[r.variant],stats:r.stats}))}/>
      <p className="my-4 text-sm text-muted-foreground">Pendentes e exclusões continuam visíveis na tabela completa; não entram como resultados zero. O recorte pareado também pode sofrer viés de duração. Candles de 15m não revelam a ordem intrabar: se stop e alvo aparecem juntos, stop primeiro. Swing tem risco de gap e não inclui juros, aluguel, financiamento, dividendos ou impostos.</p>
      <p className="mt-6 border-t border-border pt-4 text-xs text-muted-foreground">Registros: {data.first.slice(0,10)} a {data.last.slice(0,10)} · preços até {data.through.slice(0,10)} · calculado em {new Date(data.computedAt).toLocaleString("pt-BR")}. Decisões, operações e resultados originais não foram regravados. Teste retrospectivo exploratório, não validação fora da amostra nem recomendação.</p>
    </>}
  </AppShell>;
}
function Table({rows,money,original=false}:{rows:{label:string;stats:ResearchSummary}[];money:(n:number)=>string;original?:boolean}){
  return <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-sm [&_th]:px-3 [&_td]:px-3 [&_th]:whitespace-nowrap [&_td:not(:first-child)]:whitespace-nowrap"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-3">Cenário</th><th>N</th><th>Concluídas</th><th>Lucros / perdas</th><th>Pendentes / excluídas</th><th>Bruto</th><th>Custos atuais</th><th>Líquido recalculado</th>{original&&<th>Líquido anterior*</th>}</tr></thead><tbody>{rows.map(({label,stats:s})=><tr key={label} className="border-b border-border"><td className="py-4 pr-4">{label}</td><td>{s.n}</td><td>{s.closed}</td><td>{s.wins} / {s.losses}</td><td>{s.unresolved} / {s.excluded}</td><td className="num">{money(s.gross)}</td><td className="num">{money(s.costs)}</td><td className={`num ${s.net>=0?"text-success":"text-destructive"}`}>{money(s.net)}</td>{original&&<td className="num">{money(s.oldNet)}</td>}</tr>)}</tbody></table>{original&&<p className="mt-2 text-xs text-muted-foreground">*Valor gravado quando disponível; caso contrário, calculado com a premissa antiga de 0,26%.</p>}</div>;
}