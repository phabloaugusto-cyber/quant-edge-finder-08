-- 0012: pesquisa forward PRÉ-REGISTRADA (NS3 — reversão RSI(2) em tendência de alta, SPY/QQQ 1d). Aditivo e só INSERT.
-- Não altera setups, setup_maturity, refresh_setup_maturity, setup_usage_tiers, sinais, carteiras nem os Engines 1.0/2.0.
-- NS3 não entra em `setups` de propósito: o Engine 1.0 (congelado) e o replay leem essa tabela.
CREATE TABLE IF NOT EXISTS public.research_setups (
  code             text PRIMARY KEY,
  name             text NOT NULL,
  market           text NOT NULL CHECK (market IN ('B3','US')),
  timeframe        text NOT NULL,
  usage_tier       text NOT NULL CHECK (usage_tier IN ('pesquisa','pre_piloto','piloto','pleno')),
  fwd_required     integer NOT NULL,
  forward_from     timestamptz NOT NULL,
  prereg_sha256    text NOT NULL,
  prereg_path      text NOT NULL,
  rules            jsonb NOT NULL,
  holdout          jsonb NOT NULL,
  kill_rule        jsonb NOT NULL,
  costs            jsonb NOT NULL,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.research_forward_events (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setup_code       text NOT NULL REFERENCES public.research_setups(code),
  symbol           text NOT NULL,
  timeframe        text NOT NULL DEFAULT '1d',
  event_type       text NOT NULL CHECK (event_type IN ('signal','entry','exit')),
  bar_ts           timestamptz NOT NULL,
  price            numeric NOT NULL,
  signal_ts        timestamptz,
  entry_ts         timestamptz,
  entry_price      numeric,
  exit_signal_ts   timestamptz,
  exit_reason      text,
  bars_held        integer,
  gross_pct        numeric,
  net_base_pct     numeric,
  net_stress_pct   numeric,
  cost_base_bps    numeric,
  cost_stress_bps  numeric,
  details          jsonb NOT NULL DEFAULT '{}'::jsonb,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (setup_code, symbol, event_type, bar_ts)
);
CREATE INDEX IF NOT EXISTS research_forward_events_setup_idx ON public.research_forward_events (setup_code, symbol, bar_ts);
ALTER TABLE public.research_setups ENABLE ROW LEVEL SECURITY;
CREATE POLICY research_setups_public_read ON public.research_setups FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.research_setups TO anon, authenticated;
GRANT ALL ON public.research_setups TO service_role;
ALTER TABLE public.research_forward_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY research_forward_events_public_read ON public.research_forward_events FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON public.research_forward_events TO anon, authenticated;
GRANT ALL ON public.research_forward_events TO service_role;

-- Episódios = sinal + entrada + saída. overlaps_other_symbol: outro ativo do mesmo setup posicionado ao mesmo tempo (N efetivo menor).
CREATE OR REPLACE VIEW public.v_research_forward_episodes WITH (security_invoker = true) AS
WITH ep AS (
  SELECT s.setup_code, s.symbol, s.timeframe, s.bar_ts AS signal_ts, s.price AS signal_close,
         e.bar_ts AS entry_ts, e.price AS entry_price, x.bar_ts AS exit_ts, x.price AS exit_price, x.exit_signal_ts, x.exit_reason,
         x.bars_held, x.gross_pct, x.net_base_pct, x.net_stress_pct,
         CASE WHEN x.id IS NOT NULL THEN 'closed' WHEN e.id IS NOT NULL THEN 'open' ELSE 'signal' END AS status,
         'primary'::text AS episode_role
  FROM public.research_forward_events s
  LEFT JOIN public.research_forward_events e ON e.setup_code = s.setup_code AND e.symbol = s.symbol AND e.event_type = 'entry' AND e.signal_ts = s.bar_ts
  LEFT JOIN public.research_forward_events x ON x.setup_code = s.setup_code AND x.symbol = s.symbol AND x.event_type = 'exit' AND x.entry_ts = e.bar_ts
  WHERE s.event_type = 'signal'
)
SELECT ep.*,
  EXISTS (SELECT 1 FROM ep o WHERE o.setup_code = ep.setup_code AND o.symbol <> ep.symbol AND o.entry_ts IS NOT NULL AND ep.entry_ts IS NOT NULL
          AND o.entry_ts <= COALESCE(ep.exit_ts, 'infinity'::timestamptz) AND COALESCE(o.exit_ts, 'infinity'::timestamptz) >= ep.entry_ts) AS overlaps_other_symbol
FROM ep;
GRANT SELECT ON public.v_research_forward_episodes TO anon, authenticated;

INSERT INTO public.research_setups (code, name, market, timeframe, usage_tier, fwd_required, forward_from, prereg_sha256, prereg_path, rules, holdout, kill_rule, costs, note)
VALUES ('NS3', 'Reversão RSI(2) em tendência de alta (só compra)', 'US', '1d', 'pre_piloto', 10, '2026-12-05T00:00:00Z',
  '4711c146518896c54f95c156425365ba099d1bcbf0f364b23f24c8fd30242b6f', 'quant-maturity/new-setups-20261205/PREREG.md',
  '{"entry": "close > SMA200 e RSI(2) Wilder < 10 no fechamento; compra na abertura seguinte", "exit": "1º fechamento com close > SMA5 ou 10º pregão na posição; vende na abertura seguinte", "position": "1 por ativo (episódio primário), só compra", "bars": "só barras diárias finais (fechamento + 18h); remove volume 0 com O=H=L=C; aquecimento 260 barras", "universe": ["SPY", "QQQ"]}'::jsonb, '{"method": "prereg-ns-1", "range": "1996-01-01..2022-09-30", "n": 377, "rate_per_year": 14.1, "avg_bars_held": 3.59, "base_mean_pct": 0.4494, "base_sd_pct": 1.8362, "base_ci95_pct": [0.2001, 0.7047], "p_boot": 0.000212, "stress_mean_pct": 0.3526, "stress_ci95_lo_pct": 0.1025, "h1_mean_pct": 0.6054, "h2_mean_pct": 0.344, "wf_windows_positive": 9, "wf_windows_valid": 9, "holm_family18": 0.0034, "holm_family39": 0.0078, "excess_vs_bh_mean_pct": 0.3334, "excess_vs_bh_ci95_pct": [0.0792, 0.5915], "cagr_strategy": 0.0429, "cagr_buy_hold": 0.071, "max_dd_strategy": -0.1441, "max_dd_buy_hold": -0.6935, "bootstrap": "blocos móveis de 12 meses sobre meses de entrada, 10.000 reamostragens, semente 20261205"}'::jsonb, '{"a": "após 10 episódios forward fechados, média líquida base ≤ 0 → volta a pesquisa", "b": "com n ≥ 5, média forward < 0,4494% − 2 × 1,8362%/√n → volta a pesquisa", "c": "24 meses sem 10 episódios e média ≤ 0 → volta a pesquisa", "promotion": "10 episódios sem parada → avaliar piloto pelo critério bayesiano existente"}'::jsonb, '{"SPY": {"base_bps_rt": 1.948, "stress_bps_rt": 10.454}, "QQQ": {"base_bps_rt": 2.363, "stress_bps_rt": 13.449}, "source": "política EUA 0,01% + spread (s5 cost_model.json)"}'::jsonb,
  'Connors & Alvarez (2008); Jegadeesh (1990); Lehmann (1990). Pré-piloto aprovado pelo usuário em 05/12/2026: não operar até 10 episódios forward.')
ON CONFLICT (code) DO NOTHING;