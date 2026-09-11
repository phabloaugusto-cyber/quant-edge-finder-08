export interface AuditCandidate {
  symbol: string;
  timeframe: string;
  status: string;
  setup: string | null;
  score: number | null;
  protection: number | null;
  confidence: string | null;
  reasons: string[];
}

export interface AuditRunReport {
  id: string;
  started_at: string;
  finished_at: string | null;
  engine_version: string;
  status: string;
  combinations_analyzed: number;
  technical_signals: number;
  valid_setups: number;
  statistical_edge: number;
  regime_compatible: number;
  risk_accepted: number;
  high_confidence: number;
  approved: number;
  details: unknown;
}

export function auditCandidates(run: AuditRunReport): AuditCandidate[] {
  const details = run.details as { candidates?: AuditCandidate[] } | null;
  return Array.isArray(details?.candidates) ? details.candidates : [];
}

export function insufficientCount(run: AuditRunReport) {
  const details = run.details as { insufficient_data?: number } | null;
  return Number(details?.insufficient_data ?? 0);
}

export function auditConclusion(run: AuditRunReport) {
  if (run.status !== "success") return "A análise não foi concluída. Consulte o aviso de erro antes de usar os resultados.";
  if (run.combinations_analyzed === 0) return "Nenhuma combinação foi analisada nesta rodada.";
  if (run.approved > 0) {
    return `${run.approved} candidato${run.approved === 1 ? " foi aprovado" : "s foram aprovados"}. Isso indica oportunidades segundo as regras do motor, não garantia de resultado.`;
  }
  if (run.technical_signals === 0) return "Nenhum sinal técnico foi encontrado nesta rodada.";
  return "Nenhum candidato passou por todos os filtros nesta rodada. O motor não recomendou novas entradas.";
}

export function frequentReasons(candidates: AuditCandidate[]) {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    for (const reason of candidate.reasons ?? []) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([reason, count]) => ({ reason, count }));
}

export async function downloadAuditPdf(run: AuditRunReport) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const candidates = auditCandidates(run);
  const reasons = frequentReasons(candidates);
  const date = new Date(run.finished_at ?? run.started_at).toLocaleString("pt-BR");
  const approved = candidates.filter((c) => c.status.startsWith("APROVADO"));
  const rejected = candidates.filter((c) => c.status === "REJEITADO");
  let y = 20;

  const line = (text: string, size = 10, gap = 6) => {
    doc.setFontSize(size);
    const wrapped = doc.splitTextToSize(text, 172) as string[];
    if (y + wrapped.length * gap > 280) {
      doc.addPage();
      y = 20;
    }
    doc.text(wrapped, 19, y);
    y += wrapped.length * gap;
  };

  doc.setTextColor(24, 35, 43);
  doc.setFont("helvetica", "bold");
  line("QUANT TERMINAL", 11, 7);
  line("Relatório simples da Auditoria", 20, 9);
  doc.setFont("helvetica", "normal");
  line(`${date} | Engine ${run.engine_version}`, 9, 8);
  doc.setDrawColor(49, 175, 140);
  doc.line(19, y, 191, y);
  y += 10;

  doc.setFont("helvetica", "bold");
  line("Resposta direta", 13, 7);
  doc.setFont("helvetica", "normal");
  line(auditConclusion(run), 11, 8);

  doc.setFont("helvetica", "bold");
  line("O que aconteceu nesta rodada", 13, 8);
  doc.setFont("helvetica", "normal");
  line(`Combinações examinadas: ${run.combinations_analyzed}`);
  line(`Sinais técnicos encontrados: ${run.technical_signals}`);
  line(`Setups válidos: ${run.valid_setups}`);
  line(`Com vantagem estatística: ${run.statistical_edge}`);
  line(`Passaram pelo risco: ${run.risk_accepted}`);
  line(`Aprovados: ${run.approved}`);
  line(`Dados insuficientes: ${insufficientCount(run)}`, 10, 9);

  doc.setFont("helvetica", "bold");
  line("Decisões registradas", 13, 8);
  doc.setFont("helvetica", "normal");
  line(`Aprovadas: ${approved.length} | Rejeitadas: ${rejected.length} | Outras: ${Math.max(0, candidates.length - approved.length - rejected.length)}`, 10, 8);
  for (const candidate of candidates.slice(0, 30)) {
    line(`${candidate.symbol} ${candidate.timeframe}: ${candidate.status} | Score ${candidate.score ?? "—"} | Proteção ${candidate.protection ?? "—"} | Confiança ${candidate.confidence ?? "—"}`, 9, 5);
  }
  if (candidates.length > 30) line(`Mais ${candidates.length - 30} decisões estão disponíveis na tela.`, 9, 8);

  if (reasons.length > 0) {
    doc.setFont("helvetica", "bold");
    line("Principais motivos de bloqueio ou ressalva", 13, 8);
    doc.setFont("helvetica", "normal");
    for (const item of reasons) line(`${item.count}x — ${item.reason}`, 9, 6);
  }

  y += 3;
  doc.setFont("helvetica", "italic");
  line("Este relatório explica a decisão do motor nesta rodada. Não mede lucro futuro e não é recomendação de investimento.", 9, 5);
  doc.save(`auditoria-${new Date(run.started_at).toISOString().slice(0, 10)}-${run.id.slice(0, 8)}.pdf`);
}