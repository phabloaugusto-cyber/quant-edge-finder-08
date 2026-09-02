import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader, Panel } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/useAuth";
import { EmptyState } from "./painel";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Administração — Quant Terminal" },
      {
        name: "description",
        content:
          "Configure pesos do score, faixas de classificação, limites de risco, ativos e setups sem escrever código.",
      },
      { property: "og:title", content: "Administração — Quant Terminal" },
      {
        property: "og:description",
        content: "Pesos, limites, ativos e setups configuráveis pelo painel.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Admin,
});

function Admin() {
  const { isAdmin, loading } = useAuth();
  const qc = useQueryClient();

  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("system_settings")
        .select("key, value, category, label, description")
        .order("category");
      if (error) throw error;
      return data;
    },
  });

  const assets = useQuery({
    queryKey: ["assets-admin"],
    queryFn: async () => {
      const { data, error } = await supabase.from("assets").select("*").order("symbol");
      if (error) throw error;
      return data;
    },
  });

  const setups = useQuery({
    queryKey: ["setups-admin"],
    queryFn: async () => {
      const { data, error } = await supabase.from("setups").select("*").order("code");
      if (error) throw error;
      return data;
    },
  });

  const saveSetting = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: Record<string, unknown> }) => {
      const { error } = await supabase
        .from("system_settings")
        .update({ value: value as never })
        .eq("key", key);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Configuração salva");
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao salvar"),
  });

  const toggleSetup = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      const { error } = await supabase.from("setups").update({ is_active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Setup atualizado");
      void qc.invalidateQueries({ queryKey: ["setups-admin"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao atualizar"),
  });

  const addAsset = useMutation({
    mutationFn: async (payload: { symbol: string; name: string; market: string; sector: string }) => {
      const { error } = await supabase.from("assets").insert({
        symbol: payload.symbol.toUpperCase(),
        name: payload.name || null,
        market: payload.market || "B3",
        sector: payload.sector || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Ativo adicionado");
      void qc.invalidateQueries({ queryKey: ["assets-admin"] });
      void qc.invalidateQueries({ queryKey: ["assets"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao adicionar"),
  });

  const removeAsset = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("assets").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Ativo removido");
      void qc.invalidateQueries({ queryKey: ["assets-admin"] });
      void qc.invalidateQueries({ queryKey: ["assets"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao remover"),
  });

  const [form, setForm] = useState({ symbol: "", name: "", market: "B3", sector: "" });

  if (!loading && !isAdmin) {
    return (
      <AppShell>
        <PageHeader title="Administração" />
        <Panel>
          <EmptyState text="Somente administradores podem acessar esta área." />
        </Panel>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageHeader
        title="Administração"
        subtitle="Pesos, faixas, limites de risco, ativos e setups — tudo editável sem programar."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        {(settings.data ?? []).map((s) => (
          <SettingCard
            key={s.key}
            settingKey={s.key}
            label={s.label ?? s.key}
            description={s.description ?? ""}
            value={s.value as Record<string, unknown>}
            onSave={(value) => saveSetting.mutate({ key: s.key, value })}
          />
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Ativos">
          <form
            className="grid gap-2 sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!form.symbol.trim()) return;
              addAsset.mutate(form);
              setForm({ symbol: "", name: "", market: "B3", sector: "" });
            }}
          >
            <Input
              placeholder="Código"
              value={form.symbol}
              onChange={(e) => setForm({ ...form, symbol: e.target.value })}
            />
            <Input
              placeholder="Nome"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <Input
              placeholder="Setor"
              value={form.sector}
              onChange={(e) => setForm({ ...form, sector: e.target.value })}
            />
            <Button type="submit">Adicionar</Button>
          </form>
          <ul className="mt-4 space-y-1 text-sm">
            {(assets.data ?? []).map((a) => (
              <li key={a.id} className="flex items-center justify-between border-b border-border/60 py-1.5">
                <span className="num">{a.symbol}</span>
                <span className="text-xs text-muted-foreground">{a.sector ?? "—"}</span>
                <button
                  className="text-xs text-destructive hover:underline"
                  onClick={() => removeAsset.mutate(a.id)}
                >
                  remover
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Setups / estratégias">
          <ul className="space-y-2 text-sm">
            {(setups.data ?? []).map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3">
                <div>
                  <div className="num text-xs text-muted-foreground">{s.code}</div>
                  <div>{s.name}</div>
                </div>
                <Switch
                  checked={s.is_active}
                  onCheckedChange={(v) => toggleSetup.mutate({ id: s.id, is_active: v })}
                />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </AppShell>
  );
}

function SettingCard({
  settingKey,
  label,
  description,
  value,
  onSave,
}: {
  settingKey: string;
  label: string;
  description: string;
  value: Record<string, unknown>;
  onSave: (value: Record<string, unknown>) => void;
}) {
  const [draft, setDraft] = useState<Record<string, unknown>>(value);
  useEffect(() => setDraft(value), [value]);

  const entries = Object.entries(draft);

  return (
    <Panel title={label}>
      <p className="mb-3 text-xs text-muted-foreground">{description}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {entries.map(([k, v]) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={`${settingKey}-${k}`} className="text-xs">
              {k}
            </Label>
            {typeof v === "boolean" ? (
              <div className="pt-1">
                <Switch checked={v} onCheckedChange={(nv) => setDraft({ ...draft, [k]: nv })} />
              </div>
            ) : typeof v === "number" ? (
              <Input
                id={`${settingKey}-${k}`}
                type="number"
                step="any"
                className="num"
                value={String(v)}
                onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })}
              />
            ) : (
              <Input
                id={`${settingKey}-${k}`}
                className="num"
                value={typeof v === "string" ? v : JSON.stringify(v)}
                onChange={(e) => {
                  const raw = e.target.value;
                  let parsed: unknown = raw;
                  try {
                    parsed = JSON.parse(raw);
                  } catch {
                    parsed = raw;
                  }
                  setDraft({ ...draft, [k]: parsed });
                }}
              />
            )}
          </div>
        ))}
      </div>
      <Button size="sm" className="mt-4" onClick={() => onSave(draft)}>
        Salvar
      </Button>
    </Panel>
  );
}
