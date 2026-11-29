INSERT INTO public.assets (symbol, name, market, sector, currency, is_active, provider_symbol) VALUES
 ('PRIO3','PRIO','B3','Energia','BRL',true,'PRIO3.SA'),
 ('SUZB3','Suzano','B3','Materiais Básicos','BRL',true,'SUZB3.SA'),
 ('RENT3','Localiza','B3','Consumo','BRL',true,'RENT3.SA'),
 ('ELET3','Eletrobras','B3','Utilidade Pública','BRL',true,'ELET3.SA'),
 ('SBSP3','Sabesp','B3','Utilidade Pública','BRL',true,'SBSP3.SA')
ON CONFLICT DO NOTHING;
UPDATE public.system_settings SET value='["PETR4","VALE3","ITUB4","BBDC4","BOVA11","BBAS3","WEGE3","PRIO3","SUZB3","RENT3","ELET3","SBSP3"]'::jsonb, updated_at=now() WHERE key='data.ingestion_universe';