import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getDiscriminationReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { buildDiscriminationReport } = await import("@/lib/discrimination.server");
    return buildDiscriminationReport();
  });