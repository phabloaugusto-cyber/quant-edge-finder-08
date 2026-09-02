import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Quant Terminal — inteligência quantitativa de mercado" },
      {
        name: "description",
        content:
          "Plataforma quantitativa que combina dezenas de fatores para medir se existe vantagem estatística — e quando o certo é não operar.",
      },
      { property: "og:title", content: "Quant Terminal — inteligência quantitativa de mercado" },
      {
        property: "og:description",
        content:
          "Score multifator, Risk Engine, Risk Gate, paper trading e backtest. Operar melhor, não operar mais.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const PILLARS = [
  {
    title: "Score multifator 0–100",
    text: "Tendência, momentum, volume, volatilidade, estrutura, força relativa, contexto e histórico do setup — nenhum indicador decide sozinho.",
  },
  {
    title: "Risk Engine + Risk Gate",
    text: "Duas camadas independentes podem bloquear uma oportunidade aprovada pelo score, com o motivo explicado em português.",
  },
  {
    title: "Registro imutável",
    text: "Todo sinal é gravado no momento em que nasce. Depois o sistema compara previsão contra resultado real, sem viés retrospectivo.",
  },
  {
    title: "Paper trading e backtest",
    text: "Expectancy, profit factor, drawdown e desempenho por faixa de score antes de qualquer dinheiro real.",
  },
];

function Landing() {
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) void navigate({ to: "/painel" });
    });
  }, [navigate]);

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex h-14 max-w-6xl items-center px-4">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-primary" />
          <span className="num text-sm font-semibold">QUANT TERMINAL</span>
        </div>
        <Link to="/auth" className="ml-auto">
          <Button size="sm">Entrar</Button>
        </Link>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:pt-20">
        <p className="label-caps">Plataforma quantitativa de decisão</p>
        <h1 className="mt-3 max-w-3xl text-3xl font-semibold leading-tight tracking-tight sm:text-5xl">
          A pergunta não é se o ativo sobe. É se existe evidência estatística suficiente para
          assumir esse risco.
        </h1>
        <p className="mt-5 max-w-2xl text-base text-muted-foreground">
          Um motor que analisa muitos fatores simultaneamente, mede risco e retorno esperado e está
          tão preparado para dizer <span className="num text-warning">NÃO OPERAR</span> quanto para
          apontar uma oportunidade. A prioridade não é operar mais — é operar melhor.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/auth">
            <Button size="lg">Acessar plataforma</Button>
          </Link>
        </div>

        <div className="mt-16 grid gap-4 sm:grid-cols-2">
          {PILLARS.map((p) => (
            <article key={p.title} className="panel p-5">
              <h2 className="text-base font-semibold">{p.title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{p.text}</p>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}
