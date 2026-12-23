INSERT INTO public.external_series (code, name, kind, unit, provider, provider_symbol, is_active, metadata)
VALUES (
  'IRX',
  'Taxa Títulos Curtos EUA (13 sem.)',
  'rate',
  '% a.a.',
  'yahoo_finance_us',
  '^IRX',
  true,
  '{"source":"Yahoo Finance ^IRX","formula":"(1 + irx/100)^(1/252) - 1","note":"Taxa anualizada dos títulos curtos americanos de 13 semanas usada como rendimento do caixa parado"}'::jsonb
)
ON CONFLICT (code) DO NOTHING;

GRANT SELECT ON public.external_series TO authenticated;
GRANT SELECT ON public.external_series_points TO authenticated;

CREATE TABLE IF NOT EXISTS public.research_monthly_portfolios (
  code             text PRIMARY KEY,
  name             text NOT NULL,
  market           text NOT NULL DEFAULT 'US' CHECK (market IN ('B3','US')),
  usage_tier       text NOT NULL DEFAULT 'pre_piloto' CHECK (usage_tier IN ('pesquisa','pre_piloto','piloto','pleno')),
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
GRANT SELECT ON public.research_monthly_portfolios TO anon, authenticated;
GRANT ALL ON public.research_monthly_portfolios TO service_role;
ALTER TABLE public.research_monthly_portfolios ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'research_monthly_portfolios'
      AND policyname = 'research_monthly_portfolios_public_read'
  ) THEN
    CREATE POLICY research_monthly_portfolios_public_read
      ON public.research_monthly_portfolios
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.research_monthly_rebalances (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_code         text NOT NULL REFERENCES public.research_monthly_portfolios(code),
  month_key              text NOT NULL,
  signal_date            date NOT NULL,
  exec_date              date NOT NULL,
  weights                jsonb NOT NULL,
  asset_signals          jsonb NOT NULL,
  nav_base               numeric NOT NULL,
  nav_stress             numeric NOT NULL,
  month_return_base_pct  numeric,
  month_return_stress_pct numeric,
  tbill_return_pct       numeric,
  turnover_pct           numeric,
  is_live                boolean NOT NULL DEFAULT false,
  as_of_date             date NOT NULL,
  computed_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (portfolio_code, month_key)
);
CREATE INDEX IF NOT EXISTS research_monthly_rebalances_portfolio_month_idx
  ON public.research_monthly_rebalances (portfolio_code, month_key DESC);
GRANT SELECT ON public.research_monthly_rebalances TO anon, authenticated;
GRANT ALL ON public.research_monthly_rebalances TO service_role;
ALTER TABLE public.research_monthly_rebalances ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'research_monthly_rebalances'
      AND policyname = 'research_monthly_rebalances_public_read'
  ) THEN
    CREATE POLICY research_monthly_rebalances_public_read
      ON public.research_monthly_rebalances
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.research_monthly_snapshots (
  portfolio_code       text PRIMARY KEY REFERENCES public.research_monthly_portfolios(code),
  as_of_date           date NOT NULL,
  current_month        text NOT NULL,
  irx_rate_pct         numeric,
  irx_date             date,
  current_weights      jsonb NOT NULL,
  next_signal_preview  jsonb NOT NULL,
  core_metrics         jsonb NOT NULL,
  combined_70_30       jsonb NOT NULL,
  computed_at          timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.research_monthly_snapshots TO anon, authenticated;
GRANT ALL ON public.research_monthly_snapshots TO service_role;
ALTER TABLE public.research_monthly_snapshots ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'research_monthly_snapshots'
      AND policyname = 'research_monthly_snapshots_public_read'
  ) THEN
    CREATE POLICY research_monthly_snapshots_public_read
      ON public.research_monthly_snapshots
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

INSERT INTO public.research_monthly_portfolios (
  code, name, forward_from, prereg_sha256, prereg_path,
  rules, holdout, kill_rule, costs, note
)
VALUES (
  'L3_01_FABER_SMA200',
  'Alocação mensal defensiva — média de 200 pregões (Faber)',
  '2026-12-23T00:00:00Z',
  '15907cb134cf7de25889af8ff297c7afe34be99b202bcff7cbf8d48d36418cee',
  'quant-maturity/research-lote3-20261221/PREREG.md',
  '{"universe":["SPY","QQQ","IWM","DIA","GLD","TLT"],"rebalance":"Sinal no fechamento do último pregão do mês; execução na abertura do 1º pregão do mês seguinte","allocation":"1/6 do capital em cada fundo acima da média simples de 200 pregões; parcelas abaixo da média ficam em títulos curtos dos EUA (^IRX)","combined_70_30":"70% núcleo mensal + 30% tático (L2_03_BB2 + NS3, 6 vagas) com caixa parado em ^IRX"}'::jsonb,
  '{"validation_range":"2005-11-30..2021-12-31","oos_range":"2022-01-03..2026-12-18","val_stress_cagr_pct":8.65,"val_stress_max_dd_pct":-11.69,"val_stress_sharpe_excess":0.87,"val_holm_p":0.000108,"val_windows_3y_pos":"14/14","oos_stress_cagr_pct":6.98,"oos_stress_max_dd_pct":-9.41,"oos_stress_sharpe_excess":0.35,"combined_70_30_full_stress_cagr_pct":6.96,"combined_70_30_full_stress_max_dd_pct":-9.39,"combined_70_30_full_stress_sharpe":0.74}'::jsonb,
  '{"observation":"Acompanhamento mensal ao vivo em paralelo com L3_04_INVVOL_TREND; revisão após 12 meses ou se a maior queda superar o limite histórico de validação (-11,69%) por margem relevante."}'::jsonb,
  '{"SPY":{"base_bps_rt":1.948,"stress_bps_rt":10.454},"QQQ":{"base_bps_rt":2.363,"stress_bps_rt":13.449},"IWM":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"DIA":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"GLD":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"TLT":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"TBILL":{"base_bps_rt":0,"stress_bps_rt":0}}'::jsonb,
  'Vencedora pré-registrada do Lote 3 (maior relação retorno/risco sob custo estressado na validação 2005–2021).'
), (
  'L3_04_INVVOL_TREND',
  'Alocação mensal por menor oscilação em tendência',
  '2026-12-23T00:00:00Z',
  '15907cb134cf7de25889af8ff297c7afe34be99b202bcff7cbf8d48d36418cee',
  'quant-maturity/research-lote3-20261221/PREREG.md',
  '{"universe":["SPY","QQQ","IWM","DIA","GLD","TLT"],"rebalance":"Sinal no fechamento do último pregão do mês; execução na abertura do 1º pregão do mês seguinte","allocation":"Entre os fundos acima da média simples de 200 pregões, peso proporcional ao inverso da oscilação (desvio-padrão amostral dos últimos 60 retornos diários); se nenhum estiver acima da média, 100% em títulos curtos dos EUA (^IRX)","combined_70_30":"70% núcleo mensal + 30% tático (L2_03_BB2 + NS3, 6 vagas) com caixa parado em ^IRX"}'::jsonb,
  '{"validation_range":"2005-11-30..2021-12-31","oos_range":"2022-01-03..2026-12-18","val_stress_cagr_pct":10.79,"val_stress_max_dd_pct":-20.28,"val_stress_sharpe_excess":0.83,"val_holm_p":0.000633,"val_windows_3y_pos":"13/14","oos_stress_cagr_pct":8.16,"oos_stress_max_dd_pct":-15.18,"oos_stress_sharpe_excess":0.37}'::jsonb,
  '{"observation":"Acompanhamento mensal ao vivo em paralelo com L3_01_FABER_SMA200; revisão após 12 meses ou se a maior queda superar o limite histórico de validação (-20,28%) por margem relevante."}'::jsonb,
  '{"SPY":{"base_bps_rt":1.948,"stress_bps_rt":10.454},"QQQ":{"base_bps_rt":2.363,"stress_bps_rt":13.449},"IWM":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"DIA":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"GLD":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"TLT":{"base_bps_rt":3.0,"stress_bps_rt":15.0},"TBILL":{"base_bps_rt":0,"stress_bps_rt":0}}'::jsonb,
  'Aprovada no Lote 3 com maior retorno composto histórico, em paralelo com L3_01_FABER_SMA200.'
)
ON CONFLICT (code) DO NOTHING;