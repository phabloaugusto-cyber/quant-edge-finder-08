import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Entrar — Quant Terminal" },
      {
        name: "description",
        content:
          "Acesse o Quant Terminal: plataforma quantitativa de análise de mercado, score de oportunidades e paper trading.",
      },
      { property: "og:title", content: "Entrar — Quant Terminal" },
      {
        property: "og:description",
        content: "Acesse a plataforma quantitativa de análise de mercados e oportunidades.",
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
