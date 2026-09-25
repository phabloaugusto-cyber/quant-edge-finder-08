ALTER TYPE public.timeframe ADD VALUE IF NOT EXISTS '1m';
INSERT INTO public.assets (symbol, name, market, currency, is_active, provider_symbol)
VALUES ('SPY', 'SPDR S&P 500 ETF', 'US', 'USD', false, 'SPY'),
       ('QQQ', 'Invesco QQQ Trust', 'US', 'USD', false, 'QQQ')
ON CONFLICT (symbol) DO NOTHING;
INSERT INTO public.data_providers (code, name, base_url, is_active, priority, capabilities)
VALUES ('firstrate_csv', 'FirstRate Data — CSV manual', NULL, false, 99, '{"markets":["US"],"timeframes":["1m","15m","1h"],"mode":"manual_csv"}'::jsonb)
ON CONFLICT (code) DO NOTHING;