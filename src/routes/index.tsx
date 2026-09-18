import { createFileRoute, redirect } from "@tanstack/react-router";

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
  beforeLoad: () => {
    throw redirect({ to: "/painel" });
  },
  component: () => null,
});
