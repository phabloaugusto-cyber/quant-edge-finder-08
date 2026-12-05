-- 0011: fast-track de uso (tier-1.0). Aditivo: cria setup_holdout_results (avaliação hold-out estática, holdout-1),
-- setup_usage_tiers (faixa de uso por célula a cada recálculo de maturidade; só INSERT) e v_setup_usage_tier_latest.
-- Não altera setup_maturity, refresh_setup_maturity, v_setup_maturity nem o Engine 1.0.
-- Hold-out = histórico diário anterior à 1ª barra que já existiu em `candles` (B3 2024-09-02; US 2022-09-30).
CREATE TABLE IF NOT EXISTS public.setup_holdout_results (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  method_version      text NOT NULL,
  computed_at         timestamptz NOT NULL DEFAULT now(),
  setup_id            uuid NOT NULL REFERENCES public.setups(id),
  setup_code          text NOT NULL,
  engine_version      text NOT NULL,
  market              text NOT NULL CHECK (market IN ('B3','US')),
  timeframe           text NOT NULL,
  range_start         date NOT NULL,
  cutoff_date         date NOT NULL,
  n                   integer NOT NULL,
  n_approved          integer,
  base_mean_pct       numeric,
  base_sd_pct         numeric,
  base_ci_lo_pct      numeric,
  base_ci_hi_pct      numeric,
  p_one_sided_base    numeric,
  holm_p_base         numeric,
  stress_mean_pct     numeric,
  stress_sd_pct       numeric,
  stress_ci_lo_pct    numeric,
  stress_ci_hi_pct    numeric,
  p_one_sided_stress  numeric,
  holm_p_stress       numeric,
  windows_valid       integer,
  windows_pos         integer,
  half_split_date     date,
  h1_n                integer,
  h1_mean_pct         numeric,
  h2_n                integer,
  h2_mean_pct         numeric,
  long_n              integer,
  long_mean_pct       numeric,
  short_n             integer,
  short_mean_pct      numeric,
  cells_tested        integer NOT NULL,
  details             jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (method_version, setup_id, engine_version, market, timeframe)
);
COMMENT ON TABLE public.setup_holdout_results IS 'Avaliação hold-out (histórico diário nunca visto no sistema) por célula Engine 1.0. Estática por method_version; só INSERT. p unilateral (média líquida > 0) e Holm na família de células testadas.';
ALTER TABLE public.setup_holdout_results ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS setup_holdout_results_public_read ON public.setup_holdout_results;
CREATE POLICY setup_holdout_results_public_read ON public.setup_holdout_results FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.setup_holdout_results TO anon, authenticated;
GRANT ALL ON public.setup_holdout_results TO service_role;

CREATE TABLE IF NOT EXISTS public.setup_usage_tiers (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  maturity_run_id         uuid NOT NULL,
  maturity_id             uuid REFERENCES public.setup_maturity(id),
  as_of_date              date NOT NULL,
  computed_at             timestamptz NOT NULL DEFAULT now(),
  rules_version           text NOT NULL,
  holdout_method_version  text,
  setup_id                uuid NOT NULL REFERENCES public.setups(id),
  setup_code              text NOT NULL,
  engine_version          text NOT NULL,
  market                  text NOT NULL,
  timeframe               text NOT NULL,
  usage_tier              text NOT NULL CHECK (usage_tier IN ('pesquisa','pre_piloto','piloto','pleno')),
  reason                  text NOT NULL,
  holdout_pass            boolean NOT NULL DEFAULT false,
  fwd_progress            integer NOT NULL DEFAULT 0,
  fwd_required            integer NOT NULL DEFAULT 10,
  posterior_mean_pct      numeric,
  posterior_lo_pct        numeric,
  UNIQUE (maturity_run_id, setup_id, engine_version, market, timeframe)
);
CREATE INDEX IF NOT EXISTS setup_usage_tiers_time_idx ON public.setup_usage_tiers (computed_at DESC);
COMMENT ON TABLE public.setup_usage_tiers IS 'Faixa de uso (pesquisa / pre_piloto / piloto / pleno) por célula, calculada a cada recálculo de maturidade (tier-1.0). Só INSERT. Não bloqueia geração de sinais.';
ALTER TABLE public.setup_usage_tiers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS setup_usage_tiers_public_read ON public.setup_usage_tiers;
CREATE POLICY setup_usage_tiers_public_read ON public.setup_usage_tiers FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.setup_usage_tiers TO anon, authenticated;
GRANT ALL ON public.setup_usage_tiers TO service_role;

CREATE OR REPLACE VIEW public.v_setup_usage_tier_latest WITH (security_invoker = on) AS
SELECT t.* FROM public.setup_usage_tiers t
WHERE t.maturity_run_id = (SELECT t2.maturity_run_id FROM public.setup_usage_tiers t2 ORDER BY t2.computed_at DESC LIMIT 1);
GRANT SELECT ON public.v_setup_usage_tier_latest TO anon, authenticated;

INSERT INTO public.setup_holdout_results (method_version, setup_id, setup_code, engine_version, market, timeframe, range_start, cutoff_date, n, n_approved,
  base_mean_pct, base_sd_pct, base_ci_lo_pct, base_ci_hi_pct, p_one_sided_base, holm_p_base,
  stress_mean_pct, stress_sd_pct, stress_ci_lo_pct, stress_ci_hi_pct, p_one_sided_stress, holm_p_stress,
  windows_valid, windows_pos, half_split_date, h1_n, h1_mean_pct, h2_n, h2_mean_pct, long_n, long_mean_pct, short_n, short_mean_pct, cells_tested, details) VALUES
  ('holdout-1','70941f6e-3ce9-4a88-84a1-1f87a65f73d1','SETUP01','1.0','B3','1d','2003-01-01','2024-09-02',789,0,0.386276,6.325612,-0.055112,0.827663,0.043147,0.215737,0.058221,6.319467,-0.382737,0.49918,0.3979,1,21,13,'2013-11-01',259,-0.133836,530,0.640444,589,0.689745,200,-0.507439,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 12, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "2003-08-25", "last_entry": "2024-08-09", "n_assets": 12, "years": 21.67, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000501"]}'::jsonb),
  ('holdout-1','2482bac6-2332-47bc-b180-a6c10f5b4929','SETUP02','1.0','B3','1d','2003-01-01','2024-09-02',302,0,0.820617,6.477878,0.090007,1.551226,0.013852,0.08311,0.507813,6.477805,-0.222789,1.238414,0.086548,0.519291,19,12,'2013-11-01',113,0.894876,189,0.776218,261,0.880376,41,0.440195,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 12, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "2003-07-08", "last_entry": "2024-08-07", "n_assets": 12, "years": 21.67, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000501"]}'::jsonb),
  ('holdout-1','ee96fc52-ff23-4afa-8df6-cdea2b346b43','SETUP03','1.0','B3','1d','2003-01-01','2024-09-02',334,0,0.781458,5.564387,0.184697,1.378219,0.005135,0.03727,0.468195,5.561549,-0.128261,1.064652,0.06196,0.433721,17,12,'2013-11-01',135,0.631994,199,0.882853,294,0.943036,40,-0.406143,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 12, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "2003-07-25", "last_entry": "2024-08-13", "n_assets": 12, "years": 21.67, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000501"]}'::jsonb),
  ('holdout-1','5727f11f-5029-4bb3-b6c5-3d61d7a3cd5f','SETUP05','1.0','B3','1d','2003-01-01','2024-09-02',422,0,-0.223044,6.929306,-0.884178,0.43809,0.74577,1,-0.555012,6.930414,-1.216252,0.106228,0.950028,1,22,8,'2013-11-01',181,-1.058362,241,0.404311,328,0.016472,94,-1.058802,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 12, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "2003-06-20", "last_entry": "2024-08-05", "n_assets": 12, "years": 21.67, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000501"]}'::jsonb),
  ('holdout-1','70941f6e-3ce9-4a88-84a1-1f87a65f73d1','SETUP01','1.0','US','1d','1996-01-01','2022-09-30',132,0,-0.305529,3.098349,-0.834095,0.223038,0.871381,1,-0.40212,3.098093,-0.930643,0.126402,0.932051,1,6,1,'2009-05-16',55,-0.275591,77,-0.326913,106,0.046885,26,-1.742293,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 36, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "1996-12-02", "last_entry": "2022-08-09", "n_assets": 2, "years": 26.75, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000502"]}'::jsonb),
  ('holdout-1','2482bac6-2332-47bc-b180-a6c10f5b4929','SETUP02','1.0','US','1d','1996-01-01','2022-09-30',89,0,1.014374,3.680359,0.249744,1.779004,0.004659,0.03727,0.917139,3.678687,0.152856,1.681421,0.009336,0.074691,4,4,'2009-05-16',55,0.607108,34,1.673186,79,1.200857,10,-0.458844,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 36, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "1996-10-28", "last_entry": "2022-04-05", "n_assets": 2, "years": 26.75, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000502"]}'::jsonb),
  ('holdout-1','ee96fc52-ff23-4afa-8df6-cdea2b346b43','SETUP03','1.0','US','1d','1996-01-01','2022-09-30',31,0,0.18545,3.221754,-0.948692,1.319593,0.374298,1,0.088739,3.221622,-1.045357,1.222835,0.439056,1,0,0,'2009-05-16',17,0.654377,14,-0.383961,14,-0.370349,17,0.643167,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 36, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "1997-01-14", "last_entry": "2021-06-17", "n_assets": 2, "years": 26.75, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000502"]}'::jsonb),
  ('holdout-1','5727f11f-5029-4bb3-b6c5-3d61d7a3cd5f','SETUP05','1.0','US','1d','1996-01-01','2022-09-30',14,0,-0.382175,4.658547,-2.822472,2.058121,0.620562,1,-0.485664,4.658595,-2.925985,1.954657,0.651758,1,0,0,'2009-05-16',12,0.078674,2,-3.147273,8,-0.156177,6,-0.683506,8,'{"population": "replay-v2 Engine 1.0 1d, source=signal, primário, dedup (ativo,setup,direção,generated_at), warmup>=900 barras, entrada E saída antes do corte; purga por janela", "exclusions": ["SUZB3<2018-01-01", "WEGE3<2008-01-01"], "costs": "base = política + spread base; estresse = 2x política + spread de estresse (out/cost_model.json do S5)", "windows_months": 36, "window_min_n": 10, "p_value": "unilateral, aproximação normal (z)", "holm_family": "8 células 1d (B3/US x SETUP01/02/03/05)", "first_entry": "1998-11-10", "last_entry": "2021-11-09", "n_assets": 2, "years": 26.75, "source_backtest_run_ids": ["00000000-0000-4000-8000-000000000502"]}'::jsonb)
ON CONFLICT (method_version, setup_id, engine_version, market, timeframe) DO NOTHING;