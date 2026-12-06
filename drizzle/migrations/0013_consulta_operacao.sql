-- 0013: Consulta de operação (análogos históricos + calibração walk-forward). Aditivo: só CREATE TABLE/INDEX/POLICY/GRANT.
-- Não altera nenhuma tabela, view ou função existente; não toca Engine 1.0/2.0, setups, sinais, carteiras nem setup_maturity.
-- Valores de retorno/MAE em FRAÇÃO (0,01 = 1%). Dados gravados só por INSERT (DESIGN.md em /workspace/quant-maturity/consulta-20261205).
CREATE TABLE IF NOT EXISTS public.consulta_runs (
  run_id         text PRIMARY KEY,
  design_sha256  text NOT NULL,
  data_through   date NOT NULL,
  method         jsonb NOT NULL,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.consulta_analog_stats (
  id               bigserial PRIMARY KEY,
  run_id           text NOT NULL REFERENCES public.consulta_runs(run_id),
  symbol           text NOT NULL,
  market           text NOT NULL CHECK (market IN ('B3','US')),
  scope            text NOT NULL CHECK (scope IN ('mercado','ativo')),
  cell             text NOT NULL,
  horizon          integer NOT NULL,
  direction        text NOT NULL CHECK (direction IN ('compra','venda')),
  cost_bps         numeric NOT NULL,
  n                integer NOT NULL,
  n_eff            integer NOT NULL,
  mean_net         numeric, sd_net numeric, ci_lo numeric, ci_hi numeric, z numeric,
  pct_fav          numeric, median_net numeric, p10_net numeric, p90_net numeric, worst_net numeric,
  mae_median       numeric, mae_p90 numeric, stop_rate numeric, median_abs_gross numeric,
  verdict          text CHECK (verdict IS NULL OR verdict IN ('a_favor','neutro','contra')),
  confidence       text,
  first_date       date, last_date date,
  UNIQUE (run_id, symbol, scope, cell, horizon, direction)
);
CREATE TABLE IF NOT EXISTS public.consulta_calibration (
  id          bigserial PRIMARY KEY,
  run_id      text NOT NULL REFERENCES public.consulta_runs(run_id),
  market      text NOT NULL, horizon integer NOT NULL, direction text NOT NULL,
  bucket      text NOT NULL CHECK (bucket IN ('a_favor','neutro','contra','incondicional')),
  n integer NOT NULL, n_eff integer,
  mean_net numeric, pct_fav numeric, median_net numeric, p10_net numeric, worst_net numeric,
  mae_median numeric, mae_p90 numeric, stop_rate numeric,
  UNIQUE (run_id, market, horizon, direction, bucket)
);
CREATE TABLE IF NOT EXISTS public.consulta_power (
  id          bigserial PRIMARY KEY,
  run_id      text NOT NULL REFERENCES public.consulta_runs(run_id),
  market      text NOT NULL, horizon integer NOT NULL, direction text NOT NULL,
  d1 numeric, p1 numeric, p1_holm numeric, d1_h1 numeric, d1_h2 numeric, neff_fav integer, neff_notfav integer,
  d2 numeric, p2 numeric, p2_holm numeric, d2_h1 numeric, d2_h2 numeric, neff_con integer, neff_notcon integer,
  split_date date, period_start date, period_end date,
  status      text NOT NULL CHECK (status IN ('comprovado_ambos','comprovado_retorno','comprovado_risco','sem_poder')),
  UNIQUE (run_id, market, horizon, direction)
);
CREATE INDEX IF NOT EXISTS consulta_analog_stats_lookup_idx ON public.consulta_analog_stats (run_id, symbol, horizon, direction);
ALTER TABLE public.consulta_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consulta_analog_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consulta_calibration ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consulta_power ENABLE ROW LEVEL SECURITY;
CREATE POLICY consulta_runs_public_read ON public.consulta_runs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY consulta_analog_stats_public_read ON public.consulta_analog_stats FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY consulta_calibration_public_read ON public.consulta_calibration FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY consulta_power_public_read ON public.consulta_power FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.consulta_runs, public.consulta_analog_stats, public.consulta_calibration, public.consulta_power TO anon, authenticated;
GRANT ALL ON public.consulta_runs, public.consulta_analog_stats, public.consulta_calibration, public.consulta_power TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.consulta_analog_stats_id_seq, public.consulta_calibration_id_seq, public.consulta_power_id_seq TO service_role;