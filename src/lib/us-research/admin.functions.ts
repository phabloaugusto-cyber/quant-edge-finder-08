import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const importAdminStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const { importAdminSession } = await import("./admin.server");
  const current = await importAdminSession();
  return { unlocked: current.data.unlocked === true };
});

export const unlockImportFn = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ cpf: z.string().regex(/^\d{11}$/), password: z.string().min(1).max(256) }).parse(data))
  .handler(async ({ data }) => {
    const { importAdminSession, verifyAdmin } = await import("./admin.server");
    if (!verifyAdmin(data.cpf, data.password)) return { ok: false };
    const current = await importAdminSession();
    await current.update({ unlocked: true });
    return { ok: true };
  });

export const lockImportFn = createServerFn({ method: "POST" }).handler(async () => {
  const { importAdminSession } = await import("./admin.server");
  const current = await importAdminSession();
  await current.clear();
  return { ok: true };
});