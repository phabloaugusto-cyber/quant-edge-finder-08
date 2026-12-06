import { createServerFn } from "@tanstack/react-start";
import type { ConsultaInput } from "@/lib/consulta/consulta.server";

// Consulta de operação: só leitura (ver src/lib/consulta/consulta.server.ts).
export const runConsultaFn = createServerFn({ method: "POST" })
  .inputValidator((data: ConsultaInput) => data)
  .handler(async ({ data }) => {
    const { runConsulta } = await import("@/lib/consulta/consulta.server");
    return runConsulta(data);
  });
