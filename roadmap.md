# Roadmap — Quant Terminal

## Concluído
- [x] Etapa 1 — Arquitetura base: banco completo (ativos, candles, indicadores, regimes, estratégias/versões, setups, sinais + subscores + fatores, risk analysis, paper trades, resultados, backtests, métricas, alertas, logs, provedores, configurações), RLS (leitura autenticada / escrita admin), autenticação (e-mail + Google), primeiro usuário vira admin.
- [x] Interface dark premium (painel, ativos, página do ativo, performance, system health, administração configurável).

- [x] Ingestão de candles reais da B3 (Yahoo Finance via camada de provedores), com anti-duplicidade, detecção de gaps, atraso e falhas, tela "Dados" e endpoint de cron.

## Próximas etapas
- [ ] Etapa 2 — Indicadores (SMA/EMA, RSI, MACD, ATR, ADX, Bollinger, volume relativo) sobre os candles reais já ingeridos.
- [ ] Etapa 3 — Score quantitativo multifator com pesos vindos de system_settings.
- [ ] Etapa 4 — Detector de regime de mercado (por ativo e por índice).
- [ ] Etapa 5 — Setups e regras por regime.
- [ ] Etapa 6 — Risk Engine.
- [ ] Etapa 7 — Risk Gate com motivos explicados.
- [ ] Etapa 8 — Registro imutável dos sinais + versionamento do engine.
- [ ] Etapa 9 — Paper trading automático e acompanhamento (MFE/MAE).
- [ ] Etapa 10 — Backtesting com métricas por ativo, horário, regime e faixa de score.
- [ ] Etapa 11 — Dashboard de performance completo.
- [ ] Etapa 12 — Automação por agendamento.
- [ ] Etapa 13 — Alertas internos.
- [ ] Etapa 14 — Otimização de pesos / walk-forward.
- [ ] Etapa 15 — Machine Learning (somente se os dados justificarem).
