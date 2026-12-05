import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { indexMaturity, maturityKey, maturityTag, type MaturityRow, type MaturityTone } from "@/lib/maturity/stage";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const tones: Record<MaturityTone, string> = {
  muted: "border-border bg-muted text-muted-foreground",
  info: "border-primary/30 bg-primary/10 text-primary",
  neutral: "border-warning/30 bg-warning/10 text-warning",
  good: "border-success/30 bg-success/10 text-success",
  strong: "border-success bg-success text-success-foreground",
  bad: "border-destructive/30 bg-destructive/10 text-destructive",
};

export function MaturityBadge({ stage, reason }: { stage: string | null; reason: string | null }) {
  const tag = maturityTag(stage);
  return <TooltipProvider><Tooltip><TooltipTrigger asChild>
    <span tabIndex={0} className="inline-flex max-w-full flex-wrap items-center gap-1 align-middle">
      <Badge variant="outline" className={`${tones[tag.tone]} whitespace-nowrap`}>{tag.label}</Badge>
      {tag.research && <span className="text-[10px] text-muted-foreground">pesquisa</span>}
    </span>
  </TooltipTrigger><TooltipContent className="max-w-80 break-words">{reason ?? "Sem justificativa registrada"}</TooltipContent></Tooltip></TooltipProvider>;
}

const badgeOptions = queryOptions({
  queryKey: ["maturity-badges"], staleTime: 30_000, refetchInterval: 60_000,
  queryFn: async () => {
    const rows: MaturityRow[] = [];
    try {
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from("v_setup_maturity_latest")
          .select("setup_id, engine_version, market, timeframe, stage, reason").order("id").range(offset, offset + 499);
        if (error) return indexMaturity([]);
        for (const r of data ?? []) {
          if (r.setup_id && r.engine_version && r.market && r.timeframe && r.stage) rows.push({ ...r, setup_id: r.setup_id, engine_version: r.engine_version, market: r.market, timeframe: r.timeframe, stage: r.stage });
        }
        if ((data?.length ?? 0) < 500) break;
      }
      return indexMaturity(rows);
    } catch { return indexMaturity([]); }
  },
});

export type MaturityIdentity = { setup_id: string | null; engine_version: string; timeframe: string; assets: { market: string } | null };
export function useMaturityBadges() {
  const { data } = useQuery(badgeOptions);
  return (row: MaturityIdentity) => {
    const match = data?.get(maturityKey(row.setup_id, row.engine_version, row.assets?.market, row.timeframe));
    return match ? <MaturityBadge stage={match.stage} reason={match.reason ?? null} /> : null;
  };
}
