import { useSession } from "@tanstack/react-start/server";
import { createHash, timingSafeEqual } from "node:crypto";

type AdminSession = { unlocked?: boolean };

function sessionConfig() {
  const password = process.env['US_IMPORT_SESSION_SECRET'];
  if (!password) throw new Error("Acesso administrativo ainda não configurado.");
  return { password, name: "us-import-admin", maxAge: 60 * 60 * 8, cookie: { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" } };
}

export async function importAdminSession() { return useSession<AdminSession>(sessionConfig()); }

export async function requireImportAdmin() {
  const current = await importAdminSession();
  if (!current.data.unlocked) throw new Error("Acesso administrativo necessário para importar arquivos.");
}

function matches(input: string, expected: string): boolean {
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export function verifyAdmin(cpf: string, password: string) {
  const savedCpf = process.env['US_IMPORT_ADMIN_CPF'];
  const savedPassword = process.env['US_IMPORT_ADMIN_PASSWORD'];
  if (!savedCpf || !savedPassword) throw new Error("Acesso administrativo ainda não configurado.");
  const validCpf = matches(cpf, savedCpf);
  const validPassword = matches(password, savedPassword);
  return validCpf && validPassword;
}