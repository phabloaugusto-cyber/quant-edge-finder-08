import { createServerFn } from "@tanstack/react-start";
import { useSession } from "@tanstack/react-start/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

type AdminSession = { unlocked?: boolean };

function sessionConfig() {
  const password = process.env['US_IMPORT_SESSION_SECRET'];
  if (!password) throw new Error("Acesso administrativo ainda não configurado.");
  return { password, name: "us-import-admin", maxAge: 60 * 60 * 8, cookie: { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" } };
}

async function session() { return useSession<AdminSession>(sessionConfig()); }

export async function requireImportAdmin() {
  const current = await session();
  if (!current.data.unlocked) throw new Error("Acesso administrativo necessário para importar arquivos.");
}

function matches(input: string, expected: string): boolean {
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export const importAdminStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const current = await session();
  return { unlocked: current.data.unlocked === true };
});

export const unlockImportFn = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ cpf: z.string().regex(/^\d{11}$/), password: z.string().min(1).max(256) }).parse(data))
  .handler(async ({ data }) => {
    const cpf = process.env['US_IMPORT_ADMIN_CPF'];
    const password = process.env['US_IMPORT_ADMIN_PASSWORD'];
    if (!cpf || !password) throw new Error("Acesso administrativo ainda não configurado.");
    const validCpf = matches(data.cpf, cpf);
    const validPassword = matches(data.password, password);
    if (!validCpf || !validPassword) return { ok: false };
    const current = await session();
    await current.update({ unlocked: true });
    return { ok: true };
  });

export const lockImportFn = createServerFn({ method: "POST" }).handler(async () => {
  const current = await session();
  await current.clear();
  return { ok: true };
});