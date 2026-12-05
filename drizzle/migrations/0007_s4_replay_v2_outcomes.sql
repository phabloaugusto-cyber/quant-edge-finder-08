-- S4 (2026-12-05): replay-v2 — aditivo. Não altera dados existentes.
-- 1) Versão do replay por execução. NULL = replay-v1 (comportamento atual, inclusive da tela Teste Histórico).
ALTER TABLE public.backtest_runs ADD COLUMN IF NOT EXISTS replay_version text;
COMMENT ON COLUMN public.backtest_runs.replay_version IS 'NULL = replay-v1 (grava em candidate_outcomes). ''replay-v2'' = contexto por fim da barra, estatística em janela de 900, candles ∪ candles_history; grava em replay_outcomes.';

-- 2) Saída do replay-v2, separada de candidate_outcomes (mesmas colunas; sem FKs/índices copiados).
CREATE TABLE IF NOT EXISTS public.replay_outcomes (LIKE public.candidate_outcomes INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING GENERATED);
ALTER TABLE public.replay_outcomes ADD COLUMN IF NOT EXISTS replay_version text NOT NULL DEFAULT 'replay-v2';
ALTER TABLE public.replay_outcomes ADD PRIMARY KEY (id);
CREATE INDEX IF NOT EXISTS replay_outcomes_run_idx ON public.replay_outcomes (backtest_run_id);
CREATE INDEX IF NOT EXISTS replay_outcomes_cell_idx ON public.replay_outcomes (asset_id, timeframe, generated_at);
COMMENT ON TABLE public.replay_outcomes IS 'Saída do replay-v2 (S4). backtest_run_id sem FK de propósito: permite execuções de validação sem linha em backtest_runs.';

ALTER TABLE public.replay_outcomes ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.replay_outcomes TO anon, authenticated;
GRANT ALL ON public.replay_outcomes TO service_role;
CREATE POLICY replay_outcomes_select ON public.replay_outcomes FOR SELECT TO authenticated USING (true);
CREATE POLICY replay_outcomes_public_read ON public.replay_outcomes FOR SELECT TO anon USING (true);
CREATE POLICY replay_outcomes_admin_write ON public.replay_outcomes FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());