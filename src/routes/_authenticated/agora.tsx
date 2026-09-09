import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { TrendingUp, TrendingDown, CircleSlash, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readStoredFreshness, FRESHNESS_LABEL } from "@/lib/analysis/freshness";
import { AppShell } from "@/components/app-shell";
import { PartialScoreTag } from "@/components/partial-score-tag";
import { fmtNum } from "@/lib/quant";

export const Route = createFileRoute("/_authenticated/agora")({
  head: () => ({
    meta: [
      { title: "Vale a pena agora? — Quant Terminal" },
      {
        name: "description",
        content:
          "Resposta simples e em tempo real: quais ativos o sistema aprovou neste momento, com preço, stop e alvo.",
      },
      { property: "og:title", content: "Vale a pena agora? — Quant Terminal" },
      {
        property: "og:description",
        content: "Oportunidades aprovadas agora, com dados frescos e atualização automática.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Agora,
});

type SignalRow = {
  id: string;
  generated_at: string;
  price: number;
  direction: "long" | "short" | "none";
  score: number;
  protection_score: number | null;
  confidence_grade: string | null;
  stop_price: number | null;
  target_price: number | null;
  timeframe: string;
  risk_gate_decision: string;
  indicators_snapshot: unknown;
  assets: { symbol: string; name: string | null } | null;
};

async function loadNow(): Promise<SignalRow[]> {
  const { data, error } = await supabase
    .from("signals")
    .select(
      "id, generated_at, price, direction, score, protection_score, confidence_grade, stop_price, target_price, timeframe, risk_gate_decision, indicators_snapshot, assets(symbol, name)",
    )
    .eq("risk_gate_decision", "approved")
    .order("generated_at", { ascending: false })
    .limit(80);
  if (error) throw error;
  return (data ?? []) as unknown as SignalRow[];
}

function Agora() {
  const { data, dataUpdatedAt } = useQuery({
    queryKey: ["agora"],
    queryFn: loadNow,
    refetchInterval: 30_000,
  });

  // Atualiza em tempo real quando um novo sinal é registrado.
  useEffect(() => {
    const channel = supabase
      .channel("agora-signals")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "signals" }, () => {
        // força recarga leve
        void supabase.from("signals").select("id", { count: "exact", head: true }).limit(1);
        window.dispatchEvent(new Event("focus"));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Uma entrada por ativo+timeframe+direção (a mais recente), só com dados frescos.
  const seen = new Set<string>();
  const now: SignalRow[] = [];
  for (const s of data ?? []) {
    const key = `${s.assets?.symbol}|${s.timeframe}|${s.direction}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const f = readStoredFreshness(s.indicators_snapshot);
    if (f && f.state === "stale") continue;
    now.push(s);
  }

  const empty = (data ?? []).length === 0 || now.length === 0;

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Vale a pena agora?</h1>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="size-3" />
            Atualizado às {new Date(dataUpdatedAt).toLocaleTimeString("pt-BR")} · atualiza sozinho
          </p>
        </div>

        {empty ? (
          <div className="rounded-xl border border-border bg-card p-10 text-center">
            <CircleSlash className="mx-auto size-8 text-muted-foreground" />
            <p className="mt-4 text-lg font-medium">Nada agora</p>
            <p className="mt-1 text-sm text-muted-foreground">
              O sistema recomenda <strong>não operar</strong> neste momento. Quando algo for
              aprovado, aparece aqui sozinho.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-center text-sm text-muted-foreground">
              {now.length === 1
                ? "1 oportunidade aprovada agora:"
                : `${now.length} oportunidades aprovadas agora:`}
            </p>
            {now.map((s) => {
              const long = s.direction === "long";
              const f = readStoredFreshness(s.indicators_snapshot);
              return (
                <div
                  key={s.id}
                  className={`rounded-xl border p-5 ${
                    long
                      ? "border-emerald-500/30 bg-emerald-500/5"
                      : "border-red-500/30 bg-red-500/5"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {long ? (
                        <TrendingUp className="size-6 text-emerald-400" />
                      ) : (
                        <TrendingDown className="size-6 text-red-400" />
                      )}
                      <div>
                        <p className="text-lg font-semibold">
                          {s.assets?.symbol}{" "}
                          <span className={long ? "text-emerald-400" : "text-red-400"}>
                            {long ? "Compra" : "Venda"}
                          </span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {s.assets?.name ?? ""} · gráfico de {s.timeframe} ·{" "}
                          {new Date(s.generated_at).toLocaleString("pt-BR")}
                          {f ? ` · ${FRESHNESS_LABEL[f.state]}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="num text-lg font-semibold">R$ {fmtNum(s.price)}</p>
                      <p className="text-xs text-muted-foreground">preço de referência</p>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                    <div>
                      <p className="text-xs text-muted-foreground">Stop (saída se der errado)</p>
                      <p className="num font-medium">
                        {s.stop_price != null ? `R$ ${fmtNum(s.stop_price)}` : "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Alvo (saída se der certo)</p>
                      <p className="num font-medium">
                        {s.target_price != null ? `R$ ${fmtNum(s.target_price)}` : "—"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Score</p>
                      <p className="num font-medium">{fmtNum(s.score)}/100</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Proteção</p>
                      <p className="num flex items-center gap-1 font-medium">
                        {s.protection_score != null ? fmtNum(s.protection_score) : "—"}
                        <PartialScoreTag snapshot={s.indicators_snapshot} />
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
            <p className="pt-2 text-center text-xs text-muted-foreground">
              Isto é uma simulação educativa com dados de mercado — não é recomendação de
              investimento nem promessa de resultado.
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
}
