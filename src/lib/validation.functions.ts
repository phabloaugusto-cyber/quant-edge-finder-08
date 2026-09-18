import { createServerFn } from "@tanstack/react-start";

/** Executa o Outcome Engine manualmente (inscrição + avaliação de desfechos). */
export const runOutcomesNow = createServerFn({ method: "POST" })
  .handler(async () => {
    const { runOutcomeEngine } = await import("@/lib/outcome/engine.server");
    return await runOutcomeEngine();
  });
