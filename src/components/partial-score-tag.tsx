import { InfoHint } from "@/components/info-hint";

/**
 * Dimensões que o Protection Engine 1.0 (congelado) ainda NÃO avalia.
 * Limitação temporária: entram em versão futura do Protection Engine, sem alterar o Engine 1.0.
 */
export const PROTECTION_ENGINE_GAPS_V1 = [
  "Drawdown corrente da estratégia (campo existe em risk_analysis, não entra no score)",
  "Correlação/exposição entre ativos (campo existe em risk_analysis, não entra no score)",
  "Risco de evento — calendário econômico ainda não integrado",
] as const;

export function readProtectionGaps(snapshot: unknown) {
  const snap = (snapshot ?? null) as Record<string, unknown> | null;
  const notes = Array.isArray(snap?.["protection_notes"]) ? (snap!["protection_notes"] as string[]) : [];
  const missing = Array.isArray(snap?.["missing_components"]) ? (snap!["missing_components"] as string[]) : [];
  return { notes, missing, isPartial: notes.length > 0 || missing.length > 0 };
}

/**
 * Selo "Score parcial": sinaliza, onde a decisão é lida, que o Protection Score
 * foi calculado sem algumas dimensões. Ausência de avaliação não penaliza o score.
 */
export function PartialScoreTag({ snapshot }: { snapshot: unknown }) {
  const { notes, missing, isPartial } = readProtectionGaps(snapshot);
  if (!isPartial) return null;
  return (
    <span className="ml-1 inline-flex items-center gap-1 whitespace-nowrap rounded border border-warning/40 px-1.5 py-0.5 text-[10px] text-warning">
      Score parcial
      <InfoHint label="Por que o score é parcial">
        <p className="font-medium text-foreground">Protection Score parcial</p>
        <p className="mt-1 text-muted-foreground">
          Nem todas as dimensões de risco foram avaliadas nesta decisão. Uma dimensão não avaliada
          não gera penalidade — o score pode ficar mais alto por ausência de avaliação, e não por
          ausência de risco.
        </p>
        {notes.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-muted-foreground">
            {notes.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        )}
        {missing.length > 0 && (
          <p className="mt-2 text-muted-foreground">
            Subscores sem dado suficiente (excluídos da média): {missing.join(", ")}.
          </p>
        )}
        <p className="mt-2 font-medium text-foreground">Fora do Protection Engine 1.0</p>
        <ul className="mt-1 space-y-0.5 text-muted-foreground">
          {PROTECTION_ENGINE_GAPS_V1.map((g) => (
            <li key={g}>• {g}</li>
          ))}
        </ul>
        <p className="mt-2 text-muted-foreground">
          Limitação temporária do Protection Engine 1.0 (congelado): essas dimensões entram numa
          versão futura, não é decisão de design permanente.
        </p>
      </InfoHint>
    </span>
  );
}
