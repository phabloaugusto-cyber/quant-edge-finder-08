import { createServerFn } from "@tanstack/react-start";

export const getDiscriminationReport = createServerFn({ method: "GET" })
  .handler(async () => {
    const { buildDiscriminationReport } = await import("@/lib/discrimination.server");
    return buildDiscriminationReport();
  });