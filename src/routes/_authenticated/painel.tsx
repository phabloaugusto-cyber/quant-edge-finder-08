import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  FRESHNESS_LABEL,
  FRESHNESS_TONE,
  computeDecisionFreshness,
  freshnessDetail,
  readStoredFreshness,
} from "@/lib/analysis/freshness";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { OpportunityFunnel } from "@/components/opportunity-funnel";
import { ValidationStatusCard } from "@/components/validation-status";
import { InfoHint } from "@/components/info-hint";
import { useMaturityBadges } from "@/components/maturity-badge";
import { PartialScoreTag } from "@/components/partial-score-tag";
import { confidenceTone, protectionTone, verdictTone, DEFAULT_CONFIDENCE_RULES } from "@/lib/decision";
import { isSeriesStale, expectedLastClosedCandle } from "@/lib/market-data/session";
import { TIMEFRAME_MINUTES, type IngestTimeframe } from "@/lib/market-data/types";

import {
  DEFAULT_BANDS,
  REGIME_LABELS,
  classify,
  fmtDateTime,
  fmtNum,
  scoreTone,
  type ScoreBands,
} from "@/lib/quant";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title: "Painel de oportunidades — Quant Terminal" },
      {
        name: "description",
        content:
          "Regime de mercado, ranking de oportunidades por score, sinais recentes e operações simuladas em aberto.",
      },
      { property: "og:title", content: "Painel de oportunidades — Quant Terminal" },
      {
        property: "og:description",
        content: "Score de oportunidades, Risk Gate e desempenho do sistema em um só painel.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Painel,
});

async function loadDashboard() {
  const [
    settings,
    signals,
    trades,
    regimes,
    assets,
    run,
    rejected,
    dataStatus,
    lastIngestion,
    outClosed,
    outTracking,
    engine,
  ] = await Promise.all([
    supabase.from("system_settings").select("key, value"),
    supabase
      .from("signals")
      .select(
        "id, score, protection_score, confidence_grade, verdict, sample_size, direction, classification, generated_at, created_at, price, risk_reward, timeframe, regime, risk_gate_decision, gate_reasons, indicators_snapshot, setup_id, engine_version, assets(symbol, name, market)",
      )
      .neq("analysis_mode", "us_forward_validation")
      .order("generated_at", { ascending: false })
      .limit(40),
    supabase.from("paper_trades").select("*, assets(symbol)").eq("status", "open").limit(20),
    supabase
      .from("market_regimes")
      .select("regime, confidence, ts, scope, timeframe, details, assets(symbol)")
      .order("ts", { ascending: false })
      .limit(60),
    supabase.from("assets").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase
      .from("analysis_runs")
      .select("*")
      .not("trigger", "like", "us_%")
      .order("started_at", { ascending: false })
      .limit(1),
    supabase
      .from("rejected_candidates")
      .select("id, created_at")
      .neq("analysis_mode", "us_forward_validation")
      .gte("generated_at", new Date(Date.now() - 7 * 864e5).toISOString()),
    supabase
      .from("asset_data_status")
      .select(
        "asset_id, timeframe, is_stale, last_candle_ts, provider, last_ingested_at, last_success_at, last_error, consecutive_failures, assets(symbol)",
      ),
    supabase
      .from("ingestion_runs")
      .select("finished_at, status")
      .order("started_at", { ascending: false })
      .limit(1),
    // Contadores de Forward Validation usam EXCLUSIVAMENTE a coorte prospectiva.
    supabase
      .from("candidate_outcomes")
      .select("id", { count: "exact", head: true })
      .eq("sample_cohort", "forward")
      .eq("status", "closed"),
    supabase
      .from("candidate_outcomes")
      .select("id", { count: "exact", head: true })
      .eq("sample_cohort", "forward")
      .neq("status", "closed"),
    supabase
      .from("engine_versions")
      .select("version, label, is_active, validation_started_at")
      .eq("is_active", true)
      .limit(1),
  ]);

  const bands =
    ((settings.data?.find((s) => s.key === "score_bands")?.value as ScoreBands | undefined) ??
      DEFAULT_BANDS);

  const status = dataStatus.data ?? [];
  const vStart = engine.data?.[0]?.validation_started_at ?? null;

  // Referência de mercado: prioriza o índice (BOVA11, diário). Uma única série
  // de um ativo isolado nunca representa "o mercado".
  const regime =
    (regimes.data ?? []).find((r) => r.assets?.symbol === "BOVA11" && r.timeframe === "1d") ??
    (regimes.data ?? []).find((r) => r.assets?.symbol === "BOVA11") ??
    regimes.data?.[0] ??
    null;
  // A série que originou o regime pode estar atrasada. O valor calculado é
  // preservado, mas a interface precisa dizer isso explicitamente.
  const regimeStatus = regime
    ? status.find((s) => s.assets?.symbol === regime.assets?.symbol && s.timeframe === regime.timeframe)
    : undefined;
  const regimeStale = regimeStatus
    ? TIMEFRAME_MINUTES[regimeStatus.timeframe as IngestTimeframe]
      ? isSeriesStale(regimeStatus.timeframe as IngestTimeframe, regimeStatus.last_candle_ts)
      : regimeStatus.is_stale
    : false;

  return {
    bands,
    signals: signals.data ?? [],
    trades: trades.data ?? [],
    regime,
    regimeStale,
    regimeLastCandle: regimeStatus?.last_candle_ts ?? null,
    registeredAssets: assets.count ?? 0,
    assetsWithData: new Set(status.map((s) => s.asset_id)).size,
    seriesCount: status.length,
    // Atraso avaliado AGORA contra o último candle fechado esperado do pregão
    // da B3 — não o valor congelado na última ingestão.
    staleSeries: status.filter((s) =>
      TIMEFRAME_MINUTES[s.timeframe as IngestTimeframe]
        ? isSeriesStale(s.timeframe as IngestTimeframe, s.last_candle_ts)
        : s.is_stale,
    ).length,
    staleSeriesList: status
      .filter((s) =>
        TIMEFRAME_MINUTES[s.timeframe as IngestTimeframe]
          ? isSeriesStale(s.timeframe as IngestTimeframe, s.last_candle_ts)
          : s.is_stale,
      )
      .map((s) => ({
        symbol: s.assets?.symbol ?? "—",
        timeframe: s.timeframe,
        last: s.last_candle_ts,
        // Auditoria: o que era esperado, quem forneceu, quando foi a última
        // tentativa e por que a série ficou atrasada.
        expected: TIMEFRAME_MINUTES[s.timeframe as IngestTimeframe]
          ? expectedLastClosedCandle(s.timeframe as IngestTimeframe)
          : null,
        provider: s.provider ?? "—",
        lastAttempt: s.last_ingested_at ?? null,
        lastSuccess: s.last_success_at ?? null,
        failures: s.consecutive_failures ?? 0,
        reason:
          s.last_error ??
          (s.consecutive_failures && s.consecutive_failures > 0
            ? "Falhas consecutivas na ingestão"
            : "Provedor não entregou o candle fechado esperado (ausência de dado, não condição de mercado)"),
      })),
    validationStartedAt: vStart,
    lastIngestion: lastIngestion.data?.[0] ?? null,
    outcomesClosed: outClosed.count ?? 0,
    outcomesTracking: outTracking.count ?? 0,
    engineLabel: engine.data?.[0]?.label ?? "Engine 1.0",
    run: run.data?.[0] ?? null,
    // Rejeições separadas por coorte: nunca somar HISTORICAL em métrica FORWARD.
    rejectedForward7d: (rejected.data ?? []).filter(
      (r) => !!vStart && !!r.created_at && new Date(r.created_at) >= new Date(vStart),
    ).length,
    rejectedHistorical7d: (rejected.data ?? []).filter(
      (r) => !vStart || !r.created_at || new Date(r.created_at) < new Date(vStart),
    ).length,
  };
}

type RegimeEvidence = { label: string; value: string; supports: string };

/** Idade do sinal em relação a agora. Informativo: não expira nada. */
function formatAge(ts: string | null | undefined): string {
  if (!ts) return "—";
  const min = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h${String(min % 60).padStart(2, "0")}`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Distingue visualmente decisão prospectiva (FORWARD) de registro histórico. */
function CohortBadge({ forward }: { forward: boolean }) {
  if (forward) {
    return (
      <span className="ml-2 rounded border border-success/40 px-1 py-0.5 text-[10px] uppercase tracking-wide text-success">
        Forward
      </span>
    );
  }
  return (
    <span
      className="ml-2 rounded border border-border px-1 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground"
      title="Registro histórico/baseline: decidido antes do início da validação prospectiva. Não representa sinal atual."
    >
      Histórico · não é sinal atual
    </span>
  );
}

function Painel() {
  const maturityBadge = useMaturityBadges();
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: loadDashboard });

  const bands = data?.bands ?? DEFAULT_BANDS;
  const signals = data?.signals ?? [];
  const validationStart = data?.validationStartedAt ?? null;
  // FORWARD = decisão criada depois do início oficial da validação prospectiva.
  // Tudo anterior permanece no banco, mas é HISTORICAL/BASELINE — nunca é
  // apresentado como oportunidade atual.
  const isForward = (s: { created_at?: string | null }) =>
    !!validationStart && !!s.created_at && new Date(s.created_at) >= new Date(validationStart);
  const forwardSignals = signals.filter(isForward);
  const approved = forwardSignals.filter(
    (s) => s.risk_gate_decision === "approved" && Number(s.score) >= bands.moderate,
  );
  const candidates = forwardSignals.filter((s) => Number(s.score) >= bands.undefined);
  const historicalCandidates = signals.filter(
    (s) => !isForward(s) && Number(s.score) >= bands.undefined,
  );
  const ranking = [...signals].sort((a, b) => Number(b.score) - Number(a.score)).slice(0, 10);
  const regimeEvidence =
    ((data?.regime?.details as { evidence?: RegimeEvidence[] } | null)?.evidence ?? []);



  return (
    <AppShell>
      <PageHeader
        title="Mercado agora"
        subtitle="Inteligência de decisão e proteção. A pergunta não é para onde o preço vai, e sim se existe evidência estatística suficiente para assumir o risco agora."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="panel p-4">
          <div className="label-caps flex items-center gap-1">
            {data?.regime?.assets?.symbol
              ? `Regime — referência ${data.regime.assets.symbol} ${data.regime.timeframe}`
              : "Regime — série de referência"}
            <InfoHint label="Como o regime é classificado">
              <p className="font-medium text-foreground">Confiança na classificação do regime</p>
              <p className="mt-1 text-muted-foreground">
                Indica o quanto os indicadores concordam entre si sobre <em>qual</em> é o regime
                atual (força de ADX, direção de DI, ATR, Bollinger, RSI e estrutura de preço). Não é
                probabilidade de alta nem previsão de valorização.
              </p>
              <p className="mt-1 text-muted-foreground">
                Este card mostra apenas a série de referência acima (índice BOVA11 quando
                disponível), não o mercado inteiro. Cada ativo tem seu próprio regime na página do
                ativo.
              </p>
              {regimeEvidence.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {regimeEvidence.map((e) => (
                    <li key={e.label} className="flex justify-between gap-2">
                      <span className="text-muted-foreground">{e.label}</span>
                      <span className="num">
                        {e.value}
                        <span className="ml-1 text-muted-foreground">({e.supports})</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </InfoHint>
          </div>
          <div className="num mt-2 text-2xl font-semibold">
            {data?.regime ? REGIME_LABELS[data.regime.regime] ?? "—" : "Sem leitura"}
          </div>
          {data?.regimeStale && (
            <div className="mt-1 rounded border border-warning/40 px-2 py-1 text-[11px] text-warning">
              REFERÊNCIA DESATUALIZADA — a série {data.regime?.assets?.symbol}{" "}
              {data.regime?.timeframe} está atrasada (último candle{" "}
              {fmtDateTime(data.regimeLastCandle)}). A classificação abaixo é preservada como
              calculada, mas NÃO representa o mercado agora.
            </div>
          )}
          <div className="mt-1 text-xs text-muted-foreground">
            {data?.regime
              ? `Confiança na classificação do regime: ${fmtNum(Number(data.regime.confidence), 0)}%${
                  data.regime.assets?.symbol
                    ? ` · ${data.regime.assets.symbol} ${data.regime.timeframe}`
                    : ""
                }`
              : "Aguardando dados de mercado"}
          </div>
          {regimeEvidence.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
              {regimeEvidence.slice(0, 3).map((e) => (
                <li key={e.label} className="flex justify-between gap-2">
                  <span>{e.label}</span>
                  <span className="num">{e.value}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Stat
          label="Existem oportunidades agora? (FORWARD)"
          value={String(candidates.length)}
          hint={`${historicalCandidates.length} candidato(s) HISTORICAL/BASELINE fora da amostra prospectiva · ${data?.assetsWithData ?? 0} ativos com dados (${data?.seriesCount ?? 0} séries)`}
        />
        <Stat
          label="Quais passaram pelos filtros? (FORWARD)"
          value={String(approved.length)}
          hint={`${data?.rejectedForward7d ?? 0} recusados FORWARD nos últimos 7 dias · ${data?.rejectedHistorical7d ?? 0} historical/baseline (fora desta métrica)`}
          tone={approved.length > 0 ? "text-success" : "text-muted-foreground"}
        />
        <div className="panel p-4">
          <div className="label-caps">O sistema está funcionando bem?</div>
          <ul className="mt-2 space-y-1.5 text-sm">
            <li className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">Engine</span>
              <span className="num">{data?.engineLabel ?? "—"} · congelado</span>
            </li>
            <li className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">Dados</span>
              <span className={`num ${(data?.staleSeries ?? 0) > 0 ? "text-warning" : "text-success"}`}>
                {(data?.seriesCount ?? 0) - (data?.staleSeries ?? 0)}/{data?.seriesCount ?? 0} séries em dia
              </span>
            </li>
            {(data?.staleSeriesList?.length ?? 0) > 0 && (
              <li className="space-y-1 text-[11px] text-warning">
                <span className="label-caps block text-warning">Séries atrasadas (ausência de dado, não condição de mercado)</span>
                {data!.staleSeriesList.map((s) => (
                  <div key={`${s.symbol}-${s.timeframe}`} className="rounded border border-warning/30 px-2 py-1">
                    <span className="num font-medium">
                      {s.symbol} {s.timeframe}
                    </span>
                    <div className="text-muted-foreground">
                      Último candle: {fmtDateTime(s.last)} · Esperado: {fmtDateTime(s.expected)}
                    </div>
                    <div className="text-muted-foreground">
                      Fornecedor: {s.provider} · Última tentativa: {fmtDateTime(s.lastAttempt)} · Último
                      sucesso: {fmtDateTime(s.lastSuccess)} · Falhas seguidas: {s.failures}
                    </div>
                    <div className="text-muted-foreground">Motivo: {s.reason}</div>
                    <div className="text-muted-foreground">
                      Próxima tentativa: no próximo ciclo de ingestão agendado
                    </div>
                  </div>
                ))}
              </li>
            )}
            <li className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">Última ingestão</span>
              <span className="num text-xs">{fmtDateTime(data?.lastIngestion?.finished_at)}</span>
            </li>
            <li className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">Forward validation (coorte FORWARD)</span>
              <span className="num">
                {data?.outcomesClosed ?? 0} concluídos · {data?.outcomesTracking ?? 0} acompanhando
              </span>
            </li>
            <li className="flex items-baseline justify-between gap-2">
              <span className="text-muted-foreground">Paper trades abertos</span>
              <span className="num">{data?.trades.length ?? 0}</span>
            </li>
          </ul>
        </div>
      </div>



      {!isLoading && approved.length === 0 && (
        <div className="panel mt-4 border-warning/40 p-6 text-center">
          <p className="num text-lg font-semibold text-warning">
            NENHUMA OPORTUNIDADE DE ALTA QUALIDADE NO MOMENTO
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Não operar é uma decisão válida e desejável. O sistema só apresenta um setup quando os
            modelos, o regime e o risco/retorno sustentam a operação.
          </p>
        </div>
      )}

      <div className="mt-4">
        <ValidationStatusCard />
      </div>

      <div className="mt-4">
        <OpportunityFunnel run={data?.run ?? null} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">

        <Panel title="Ranking de oportunidades" className="lg:col-span-2">
          {ranking.length === 0 ? (
            <EmptyState text="Nenhum sinal registrado ainda. Assim que houver candles e a análise for executada, o ranking aparece aqui." />
          ) : (
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="label-caps border-b border-border text-left">
                    <th className="pb-2">Ativo</th>
                    <th className="pb-2">Sinal (TF · decisão · idade)</th>
                    <th className="pb-2">Opportunity</th>
                    <th className="pb-2">Protection</th>
                    <th className="pb-2">Confiança (N = amostra)</th>
                    <th className="pb-2">Decisão</th>
                    <th className="pb-2">R/R</th>
                    <th className="pb-2">Gate</th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.map((s) => (
                    <tr key={s.id} className="border-b border-border/60 last:border-0">
                      <td className="py-2">
                        <Link
                          to="/ativos/$symbol"
                          params={{ symbol: s.assets?.symbol ?? "" }}
                          className="num font-medium hover:text-primary"
                        >
                          {s.assets?.symbol}
                        </Link>
                        <CohortBadge forward={isForward(s)} />
                        {maturityBadge(s)}
                      </td>
                      <td className="py-2 text-[11px] text-muted-foreground">
                        <span className="num">{s.timeframe}</span> · {fmtDateTime(s.generated_at)}
                        <span className="block">
                          Idade: {formatAge(s.generated_at)} · Validade: regra de expiração ainda
                          não definida
                          <FreshnessTag
                            timeframe={s.timeframe}
                            snapshot={s.indicators_snapshot}
                            generatedAt={s.generated_at}
                            createdAt={s.created_at}
                          />
                        </span>
                      </td>
                      <td className={`num py-2 font-semibold ${scoreTone(Number(s.score), bands)}`}>
                        {fmtNum(Number(s.score), 0)}
                      </td>
                      <td
                        className={`num py-2 ${protectionTone(
                          s.protection_score === null ? null : Number(s.protection_score),
                        )}`}
                      >
                        {s.protection_score === null ? "—" : fmtNum(Number(s.protection_score), 0)}
                        <PartialScoreTag snapshot={s.indicators_snapshot} />
                      </td>
                      <td className={`num py-2 text-xs ${confidenceTone(s.confidence_grade)}`}>
                        <span className="inline-flex items-center gap-1">
                          {s.confidence_grade ?? "—"}
                          <span className="text-muted-foreground">N={s.sample_size ?? 0}</span>
                          <ConfidenceHint grade={s.confidence_grade} n={Number(s.sample_size ?? 0)} />
                        </span>
                      </td>
                      <td className="py-2 text-xs">
                        <span className={`font-medium ${verdictTone(s.verdict)}`}>
                          {s.verdict ?? classify(Number(s.score), bands)}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          Score {fmtNum(Number(s.score), 0)} · {classify(Number(s.score), bands)}
                        </span>
                      </td>
                      <td className="num py-2">{fmtNum(Number(s.risk_reward))}</td>
                      <td className="py-2 text-xs">
                        <span className="inline-flex items-center gap-1">
                          <GateTag value={s.risk_gate_decision} />
                          <GateHint reasons={s.gate_reasons} />
                        </span>
                      </td>
                    </tr>


                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Mobile: cada oportunidade vira um card legível */}
          {ranking.length > 0 && (
            <ul className="space-y-2 md:hidden">
              {ranking.map((s) => (
                <li key={s.id} className="rounded-lg border border-border/60 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to="/ativos/$symbol"
                      params={{ symbol: s.assets?.symbol ?? "" }}
                      className="num text-base font-semibold hover:text-primary"
                    >
                      {s.assets?.symbol}
                      <span className="ml-1 text-xs text-muted-foreground">{s.timeframe}</span>
                      <CohortBadge forward={isForward(s)} />
                        {maturityBadge(s)}
                    </Link>
                    <span className="inline-flex items-center gap-1 text-xs">
                      <GateTag value={s.risk_gate_decision} />
                      <GateHint reasons={s.gate_reasons} />
                    </span>
                  </div>

                  <p className="mt-1 text-[11px] text-muted-foreground">
                    <FreshnessTag
                      timeframe={s.timeframe}
                      snapshot={s.indicators_snapshot}
                      generatedAt={s.generated_at}
                      createdAt={s.created_at}
                    />
                  </p>

                  <p className={`mt-1 text-xs font-medium ${verdictTone(s.verdict)}`}>
                    {s.verdict ?? classify(Number(s.score), bands)}
                  </p>

                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Opportunity</dt>
                      <dd className={`num font-semibold ${scoreTone(Number(s.score), bands)}`}>
                        {fmtNum(Number(s.score), 0)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Protection</dt>
                      <dd
                        className={`num ${protectionTone(
                          s.protection_score === null ? null : Number(s.protection_score),
                        )}`}
                      >
                        {s.protection_score === null ? "—" : fmtNum(Number(s.protection_score), 0)}
                        <PartialScoreTag snapshot={s.indicators_snapshot} />
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Confiança / N</dt>
                      <dd
                        className={`num inline-flex items-center gap-1 ${confidenceTone(
                          s.confidence_grade,
                        )}`}
                      >
                        {s.confidence_grade ?? "—"}
                        <span className="text-muted-foreground">N={s.sample_size ?? 0}</span>
                        <ConfidenceHint grade={s.confidence_grade} n={Number(s.sample_size ?? 0)} />
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">R/R</dt>
                      <dd className="num">{fmtNum(Number(s.risk_reward))}</dd>
                    </div>
                  </dl>

                  <Link
                    to="/ativos/$symbol"
                    params={{ symbol: s.assets?.symbol ?? "" }}
                    className="mt-2 inline-block text-xs text-primary hover:underline"
                  >
                    Ver detalhes da decisão →
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel title="Faixas de classificação">
            <ul className="space-y-1 text-sm">
              <li className="flex justify-between">
                <span>Excepcional</span>
                <span className="num text-success">{bands.exceptional}–100</span>
              </li>
              <li className="flex justify-between">
                <span>Forte</span>
                <span className="num text-success">{bands.strong}–{bands.exceptional - 1}</span>
              </li>
              <li className="flex justify-between">
                <span>Moderada / observar</span>
                <span className="num text-primary">{bands.moderate}–{bands.strong - 1}</span>
              </li>
              <li className="flex justify-between">
                <span>Indefinido</span>
                <span className="num text-warning">{bands.undefined}–{bands.moderate - 1}</span>
              </li>
              <li className="flex justify-between">
                <span>Não operar</span>
                <span className="num text-destructive">&lt; {bands.undefined}</span>
              </li>
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Configurável em Administração, sem alterar código.
            </p>
          </Panel>

          <Panel title="Últimos sinais">
            {signals.length === 0 ? (
              <EmptyState text="Sem sinais registrados." />
            ) : (
              <ul className="space-y-2 text-sm">
                {signals.slice(0, 6).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2">
                    <span className="num flex flex-wrap items-center gap-2">{s.assets?.symbol}{maturityBadge(s)}</span>
                    <span className="text-xs text-muted-foreground">{fmtDateTime(s.generated_at)}</span>
                    <span className={`num ${scoreTone(Number(s.score), bands)}`}>
                      {fmtNum(Number(s.score), 0)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Operações simuladas abertas">
          {(data?.trades.length ?? 0) === 0 ? (
            <EmptyState text="Nenhuma operação simulada aberta." />
          ) : (
            <ul className="space-y-2 text-sm">
              {data?.trades.map((t) => (
                <li key={t.id} className="flex items-center justify-between">
                  <span className="num">{t.assets?.symbol}</span>
                  <span className="text-xs uppercase text-muted-foreground">{t.direction}</span>
                  <span className="num">{fmtNum(Number(t.entry_price))}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Performance do sistema">
          <p className="text-sm text-muted-foreground">
            Expectancy, profit factor, drawdown e acurácia recente aparecem aqui assim que existirem
            resultados de paper trading registrados.
          </p>
          <Link to="/performance" className="mt-3 inline-block text-sm text-primary hover:underline">
            Abrir página de performance →
          </Link>
        </Panel>
      </div>
    </AppShell>
  );
}

export function GateTag({ value }: { value: string }) {
  const map: Record<string, string> = {
    approved: "border-success/40 text-success",
    blocked: "border-destructive/40 text-destructive",
    review: "border-warning/40 text-warning",
  };
  const label: Record<string, string> = {
    approved: "Aprovado",
    blocked: "Bloqueado",
    review: "Em análise",
  };
  return (
    <span className={`rounded border px-2 py-0.5 text-[11px] ${map[value] ?? ""}`}>
      {label[value] ?? value}
    </span>
  );
}

/** Selo de qualidade do dado usado na decisão (instrumentação; não é filtro do Engine). */
export function FreshnessTag({
  timeframe,
  snapshot,
  generatedAt,
  createdAt,
}: {
  timeframe: string;
  snapshot: unknown;
  generatedAt: string;
  createdAt?: string | null;
}) {
  const f =
    readStoredFreshness(snapshot) ??
    computeDecisionFreshness(timeframe, generatedAt, createdAt ?? null, { source: "reconstructed" });
  return (
    <span className={`block ${FRESHNESS_TONE[f.state]}`} title={freshnessDetail(f)}>
      {FRESHNESS_LABEL[f.state]}
      {f.lag_bars !== null ? ` · atraso ${f.lag_bars} barra(s)` : ""}
    </span>
  );
}

export function EmptyState({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{text}</p>;
}

function ConfidenceHint({ grade, n }: { grade?: string | null; n: number }) {
  const r = DEFAULT_CONFIDENCE_RULES;
  return (
    <InfoHint label="Como a confiança é calculada">
      <p className="font-medium text-foreground">
        Confiança {grade ?? "—"} · N = {n}
      </p>
      <p className="mt-1 text-muted-foreground">
        N é o tamanho da amostra histórica de ocorrências semelhantes usada para estimar a
        vantagem estatística — não é o número de sinais nem o score.
      </p>
      <ul className="mt-2 space-y-0.5 text-muted-foreground">
        <li>N ≥ {r.min_sample_a}: confiança A</li>
        <li>N ≥ {r.min_sample_b}: confiança B+</li>
        <li>N ≥ {r.min_sample_c}: confiança B</li>
        <li>0 &lt; N &lt; {r.min_sample_c}: confiança C (amostra pequena)</li>
        <li>N = 0: confiança D</li>
      </ul>
      <p className="mt-2 text-muted-foreground">
        Divergência entre modelos ou desempenho fora da amostra abaixo do backtest rebaixam a nota.
      </p>
    </InfoHint>
  );
}

function GateHint({ reasons }: { reasons: unknown }) {
  const list = Array.isArray(reasons)
    ? reasons.map((x) => (typeof x === "string" ? x : JSON.stringify(x)))
    : [];
  return (
    <InfoHint label="Motivos do Risk Gate">
      <p className="font-medium text-foreground">Decisão do Risk Gate</p>
      <p className="mt-1 text-muted-foreground">
        O Gate avalia risco (volatilidade, distância de stop/alvo, resistências, regime). Um score
        na faixa moderada pode ser aprovado com ressalvas: a oportunidade é apenas moderada, mas
        nenhum bloqueio de risco foi acionado.
      </p>
      {list.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-muted-foreground">
          {list.map((rsn, i) => (
            <li key={i}>{rsn}</li>
          ))}
        </ul>
      )}
    </InfoHint>
  );
}
