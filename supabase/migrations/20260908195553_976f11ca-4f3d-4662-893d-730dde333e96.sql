-- Remove barras intradiárias de preenchimento do provedor (OHLC idênticos e
-- volume zero): não são negócios reais, e sim dado ausente. Elas distorcem
-- ATR, True Range, retornos e volume relativo.
CREATE TEMP TABLE _bad_series AS
SELECT DISTINCT asset_id, timeframe
FROM public.candles
WHERE timeframe <> '1d' AND volume <= 0
  AND open = high AND high = low AND low = close;

DELETE FROM public.candles
WHERE timeframe <> '1d' AND volume <= 0
  AND open = high AND high = low AND low = close;

-- Indicadores calculados sobre essas séries ficam contaminados; são apagados
-- para que o próximo ciclo os recalcule a partir dos candles válidos.
DELETE FROM public.indicators i
USING _bad_series b
WHERE i.asset_id = b.asset_id AND i.timeframe = b.timeframe;

-- As séries afetadas passam a ter lacunas reais: marcadas como atrasadas até
-- a próxima ingestão bem-sucedida confirmar a continuidade.
UPDATE public.asset_data_status s
SET is_stale = true,
    quality = 'degraded',
    last_error = 'Barras de preenchimento do provedor removidas (volume 0, OHLC idênticos) — série com lacunas reais'
FROM _bad_series b
WHERE s.asset_id = b.asset_id AND s.timeframe = b.timeframe;