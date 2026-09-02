import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel, Stat } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtDateTime, fmtNum } from "@/lib/quant";
import {
  ENGINE_STATUS_LABELS,
  ENVIRONMENT_LABELS,
  degradationStatus,
  engineStatusTone,
} from "@/lib/decision";
import { useAuth } from "@/hooks/useAuth";
import { EmptyState } from "./painel";

export const Route = createFileRoute("/_authenticated/validacao")({
  head: () => ({
    meta: [
      { title: "Validação e saúde do modelo — Quant Terminal" },
      {
        name: "description",
        content:
          "Compara backtest, fora da amostra, paper trading e validação real da mesma versão do motor para detectar degradação.",
      },
      { property: "og:title", content: "Validação e saúde do modelo — Quant Terminal" },
      {
        property: "og:description",
        content: "Engine health, comparação de ambientes e registro de operações reais de validação.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Validacao,
});

const ENVS = ["backtest", "out_of_sample", "paper", "real"] as const;

async function load() {
  const [health, strategies, setups, real, assets, suspensions] = await Promise.all([
    supabase.from("engine_health").select("*").order("computed_at", { ascending: false }).limit(400),
    supabase.from("strategies").select("id, code, name, status, status_reason, status_updated_at"),
    supabase.from("setups").select("id, code, name, status, status_reason, is_active"),
    supabase
      .from("real_validation_trades")
      .select("*, assets(symbol)")
      .order("opened_at", { ascending: false })
      .limit(100),
    supabase.from("assets").select("id, symbol").eq("is_active", true).order("symbol"),
    supabase
      .from("strategy_suspensions")
      .select("*, strategies(name), setups(name)")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  return {
    health: health.data ?? [],
    strategies: strategies.data ?? [],
    setups: setups.data ?? [],
    real: real.data ?? [],
    assets: assets.data ?? [],
    suspensions: suspensions.data ?? [],
  };
}

function Validacao() {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["validation"], queryFn: load });

  const latestByEnv = new Map<string, (typeof data extends undefined ? never : NonNullable<typeof data>["health"][number])>();
  for (const row of data?.health ?? []) {
    if (!latestByEnv.has(row.environment)) latestByEnv.set(row.environment, row);
  }
  const backtest = latestByEnv.get("backtest");
  const paper = latestByEnv.get("paper");
  const degradation = degradationStatus(
    backtest ? Number(backtest.win_rate) : null,
    paper ? Number(paper.win_rate) : null,
    paper ? Number(paper.sample_size) : 0,
  );

  const [form, setForm] = useState({
    asset_id: "",
    direction: "long",
    expected_entry: "",
    actual_entry: "",
    stop_price: "",
    target_price: "",
    exit_price: "",
    quantity: "",
    costs: "",
    engine_version: "",
    opportunity_score: "",
    protection_score: "",
    confidence_grade: "",
    notes: "",
  });

  const addReal = useMutation({
    mutationFn: async () => {
      const num = (v: string) => (v.trim() === "" ? null : Number(v));
      const expected = num(form.expected_entry);
      const actual = Number(form.actual_entry);
      const { error } = await supabase.from("real_validation_trades").insert({
        asset_id: form.asset_id,
        direction: form.direction as "long" | "short",
        expected_entry: expected,
        actual_entry: actual,
        stop_price: num(form.stop_price),
        target_price: num(form.target_price),
        exit_price: num(form.exit_price),
        quantity: num(form.quantity) ?? 0,
        costs: num(form.costs) ?? 0,
        slippage: expected === null ? null : actual - expected,
        engine_version: form.engine_version || null,
        opportunity_score: num(form.opportunity_score),
        protection_score: num(form.protection_score),
        confidence_grade: form.confidence_grade || null,
        notes: form.notes || null,
        status: form.exit_price ? "closed" : "open",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Operação de validação registrada");
      void qc.invalidateQueries({ queryKey: ["validation"] });
      setForm({ ...form, expected_entry: "", actual_entry: "", exit_price: "", notes: "" });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao registrar"),
  });

  return (
    <AppShell>
      <PageHeader
        title="Validação e saúde do motor"
        subtitle="A vantagem sobrevive quando nos aproximamos do mercado real? Backtest, fora da amostra, paper e validação real lado a lado."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ENVS.map((env) => {
          const row = latestByEnv.get(env);
          return (
            <Stat
              key={env}
              label={ENVIRONMENT_LABELS[env] ?? env}
              value={row?.win_rate !== undefined && row?.win_rate !== null ? `${fmtNum(Number(row.win_rate), 1)}%` : "—"}
              hint={`N = ${row?.sample_size ?? 0}${
                row?.expectancy !== null && row?.expectancy !== undefined
                  ? ` · ${fmtNum(Number(row.expectancy), 2)}R`
                  : ""
              }`}
            />
          );
        })}
      </div>

      <Panel title="Detector de degradação" className="mt-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className={`num text-lg font-semibold ${engineStatusTone(degradation.status)}`}>
            {ENGINE_STATUS_LABELS[degradation.status]}
          </span>
          <span className="text-sm text-muted-foreground">{degradation.reason}</span>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Amostras pequenas nunca são tratadas como evidência conclusiva — o N sempre fica visível.
          Os limites de atenção e degradação são configuráveis em Administração.
        </p>
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Status das estratégias">
          {(data?.strategies.length ?? 0) === 0 ? (
            <EmptyState text="Nenhuma estratégia cadastrada." />
          ) : (
            <ul className="space-y-2 text-sm">
              {data?.strategies.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-3">
                  <div>
                    <div>{s.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {s.status_reason ?? "Sem histórico suficiente para avaliar."}
                    </div>
                  </div>
                  <span className={`num text-xs ${engineStatusTone(s.status)}`}>
                    {ENGINE_STATUS_LABELS[s.status] ?? s.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Status dos setups">
          {(data?.setups.length ?? 0) === 0 ? (
            <EmptyState text="Nenhum setup cadastrado." />
          ) : (
            <ul className="space-y-2 text-sm">
              {data?.setups.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3">
                  <span>
                    <span className="num text-xs text-muted-foreground">{s.code}</span> {s.name}
                  </span>
                  <span className={`num text-xs ${engineStatusTone(s.status)}`}>
                    {ENGINE_STATUS_LABELS[s.status] ?? s.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Comparação de ambientes" className="mt-4">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="label-caps border-b border-border text-left">
                <th className="pb-2">Ambiente</th>
                <th className="pb-2 text-right">Operações (N)</th>
                <th className="pb-2 text-right">Win rate</th>
                <th className="pb-2 text-right">Expectancy</th>
                <th className="pb-2 text-right">Profit factor</th>
              </tr>
            </thead>
            <tbody>
              {ENVS.map((env) => {
                const row = latestByEnv.get(env);
                return (
                  <tr key={env} className="border-b border-border/60 last:border-0">
                    <td className="py-2">{ENVIRONMENT_LABELS[env]}</td>
                    <td className="num py-2 text-right">{row?.sample_size ?? 0}</td>
                    <td className="num py-2 text-right">
                      {row?.win_rate === null || row?.win_rate === undefined
                        ? "—"
                        : `${fmtNum(Number(row.win_rate), 1)}%`}
                    </td>
                    <td className="num py-2 text-right">
                      {row?.expectancy === null || row?.expectancy === undefined
                        ? "—"
                        : `${fmtNum(Number(row.expectancy), 2)}R`}
                    </td>
                    <td className="num py-2 text-right">
                      {row?.profit_factor === null || row?.profit_factor === undefined
                        ? "—"
                        : fmtNum(Number(row.profit_factor), 2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Real validation — registro manual" className="mt-4">
        <p className="mb-3 text-xs text-muted-foreground">
          Esta área <strong>não executa ordens</strong> e não se conecta a corretora. Serve para
          registrar manualmente operações reais controladas e comparar preço previsto, preço obtido,
          custos e slippage com o que o motor esperava.
        </p>
        {!isAdmin ? (
          <EmptyState text="Somente administradores registram operações de validação." />
        ) : (
          <form
            className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (!form.asset_id || !form.actual_entry) {
                toast.error("Informe o ativo e a entrada real.");
                return;
              }
              addReal.mutate();
            }}
          >
            <Field label="Ativo">
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={form.asset_id}
                onChange={(e) => setForm({ ...form, asset_id: e.target.value })}
              >
                <option value="">—</option>
                {data?.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.symbol}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Direção">
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={form.direction}
                onChange={(e) => setForm({ ...form, direction: e.target.value })}
              >
                <option value="long">Compra</option>
                <option value="short">Venda</option>
              </select>
            </Field>
            <NumField label="Entrada prevista" v={form.expected_entry} on={(v) => setForm({ ...form, expected_entry: v })} />
            <NumField label="Entrada real" v={form.actual_entry} on={(v) => setForm({ ...form, actual_entry: v })} />
            <NumField label="Stop" v={form.stop_price} on={(v) => setForm({ ...form, stop_price: v })} />
            <NumField label="Alvo" v={form.target_price} on={(v) => setForm({ ...form, target_price: v })} />
            <NumField label="Saída" v={form.exit_price} on={(v) => setForm({ ...form, exit_price: v })} />
            <NumField label="Quantidade" v={form.quantity} on={(v) => setForm({ ...form, quantity: v })} />
            <NumField label="Custos" v={form.costs} on={(v) => setForm({ ...form, costs: v })} />
            <Field label="Engine">
              <Input
                className="num"
                value={form.engine_version}
                onChange={(e) => setForm({ ...form, engine_version: e.target.value })}
              />
            </Field>
            <NumField label="Opportunity" v={form.opportunity_score} on={(v) => setForm({ ...form, opportunity_score: v })} />
            <NumField label="Protection" v={form.protection_score} on={(v) => setForm({ ...form, protection_score: v })} />
            <div className="sm:col-span-3 lg:col-span-6">
              <Button type="submit" size="sm" disabled={addReal.isPending}>
                Registrar operação
              </Button>
            </div>
          </form>
        )}

        <div className="mt-5 overflow-x-auto">
          {(data?.real.length ?? 0) === 0 ? (
            <EmptyState text="Nenhuma operação real de validação registrada." />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="label-caps border-b border-border text-left">
                  <th className="pb-2">Ativo</th>
                  <th className="pb-2">Abertura</th>
                  <th className="pb-2 text-right">Prevista</th>
                  <th className="pb-2 text-right">Real</th>
                  <th className="pb-2 text-right">Slippage</th>
                  <th className="pb-2 text-right">Custos</th>
                  <th className="pb-2 text-right">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {data?.real.map((t) => (
                  <tr key={t.id} className="border-b border-border/60 last:border-0">
                    <td className="num py-2">{t.assets?.symbol}</td>
                    <td className="py-2 text-xs text-muted-foreground">{fmtDateTime(t.opened_at)}</td>
                    <td className="num py-2 text-right">{fmtNum(Number(t.expected_entry))}</td>
                    <td className="num py-2 text-right">{fmtNum(Number(t.actual_entry))}</td>
                    <td className="num py-2 text-right">{fmtNum(Number(t.slippage))}</td>
                    <td className="num py-2 text-right">{fmtNum(Number(t.costs))}</td>
                    <td className="num py-2 text-right">{fmtNum(Number(t.result_amount))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Panel>

      <Panel title="Histórico de suspensões" className="mt-4">
        {(data?.suspensions.length ?? 0) === 0 ? (
          <EmptyState text="Nenhuma suspensão registrada. A suspensão automática vem desligada por padrão e é configurável em Administração." />
        ) : (
          <ul className="space-y-2 text-sm">
            {data?.suspensions.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3">
                <div>
                  <div>{s.strategies?.name ?? s.setups?.name ?? "—"}</div>
                  <div className="text-xs text-muted-foreground">{s.reason}</div>
                </div>
                <span className={`num text-xs ${engineStatusTone(s.new_status)}`}>
                  {ENGINE_STATUS_LABELS[s.new_status] ?? s.new_status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </AppShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}

function NumField({ label, v, on }: { label: string; v: string; on: (v: string) => void }) {
  return (
    <Field label={label}>
      <Input className="num" type="number" step="any" value={v} onChange={(e) => on(e.target.value)} />
    </Field>
  );
}
