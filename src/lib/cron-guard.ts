import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/**
 * Autentica chamadas dos agendamentos internos.
 * Aceita o segredo da plataforma (LOVABLE_CRON_SECRET) OU o token dedicado
 * usado pelos jobs agendados no banco (CRON_JOB_TOKEN).
 */
export async function authorizeCron(request: Request): Promise<Response | null> {
  const token = process.env["CRON_JOB_TOKEN"];
  const header = request.headers.get("authorization") ?? "";
  if (token && header === `Bearer ${token}`) return null;
  return authenticateCronRequest(request);
}
