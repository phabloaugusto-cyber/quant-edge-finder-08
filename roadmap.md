# Roadmap — Quant Terminal

## Etapa concluída — custos oficiais
- [x] Atualizar taxas das carteiras e do Motor 2.0, com símbolo nos ativos americanos.
- [x] Evitar dupla cobrança de spread no walk-forward e alinhar textos das telas.
- [x] Validar testes e compilação, sem banco nem publicação.

## Documentação técnica para integração Python
- [x] Levantar arquitetura, versões, rotas, provedores, agendamentos e variáveis sem expor segredos.
- [x] Extrair schema completo, RLS, regras dos engines, execução virtual, custos, métricas e limitações.
- [x] Incluir status das 44 séries e amostras reais de dados.
- [x] Gerar e revisar o Markdown final em Files.

## Concluído
- [x] Acesso direto sem login pelo endereço do Quant Terminal, conforme opção consciente por uso público.
- [x] Engine 1.1 experimental isolado: comparação pareada com o 1.0 no backtest, distinção entre ausência e evidência negativa, elegibilidade por timeframe e contexto auditável de regime/direção e barreiras, sem participação na Forward Validation.
- [x] Etapa 1 — Arquitetura base: banco completo (ativos, candles, indicadores, regimes, estratégias/versões, setups, sinais + subscores + fatores, risk analysis, paper trades, resultados, backtests, métricas, alertas, logs, provedores, configurações), RLS (leitura autenticada / escrita admin), autenticação (e-mail + Google), primeiro usuário vira admin.
- [x] Interface dark premium (painel, ativos, página do ativo, performance, system health, administração configurável).

- [x] Ingestão de candles reais da B3 (Yahoo Finance via camada de provedores), com anti-duplicidade, detecção de gaps, atraso e falhas, tela "Dados" e endpoint de cron.
- [x] Etapa 2 — Indicadores reais (SMA/EMA, RSI, MACD, ATR, ADX, DI, Bollinger, momentum, volume relativo, volatilidade, estrutura) com parâmetros, versão e computed_at, sem look-ahead.
- [x] Etapa 3 — Score quantitativo multifator (oportunidade + proteção) com pesos vindos de system_settings.
- [x] Etapa 4 — Detector de regime de mercado auditável, com evidências e bias multi-timeframe (15m/1h/1d).
- [x] Etapa 5 — Setups reais detectados por regime, com histórico próprio (N, win rate, expectancy) por ativo.
- [x] Etapa 6/7 — Risk Engine e Risk Gate com motivos explicados e estágios de rejeição registrados.
- [x] Etapa 8 — Registro imutável de sinais e rejeições com snapshot de indicadores/parâmetros e versão do engine.
- [x] Tela Analytics Audit: candles → indicadores → regime → setup → score → decisão, para inspeção manual.

## Próximas etapas
- [x] Corrigir custos ida e volta B3 0,05% / US 0,01% e recalcular relatórios preservando registros originais.
- [x] Restringir novas entradas da carteira C a APROVADO, sem apagar operações com ressalvas já feitas.
- [x] Testar saída alternativa em shadow isolado e comparar com day trade original.
- [x] Integrar Alpaca IEX para preços US; acesso validado, sem ordens reais. Candles do Engine permanecem na fonte anterior.
- [x] Auditar e corrigir o acompanhamento Alpaca de 23/11: disparo a cada minuto durante todo o pregão, consulta conjunta de SPY/QQQ, tolerância de 5 s para relógio da fonte e registro persistente de falhas, retornos vazios e cotações descartadas.
- [ ] Validar gravações reais e os novos logs durante o próximo pregão — depende da publicação desta versão e da abertura de Nova York.
- [ ] Conectar dados B3 em tempo real — Alpaca escolhida não cobre ações brasileiras; depende de outro provedor.
- [x] Agora US isolado: coleta SPY/QQQ, Engine 1.0 congelado, carteira C em USD, página e testes de capital/horários/aprovação/saída.
- [ ] Ativar o Agora US agendado no endereço publicado — depende de publicação autorizada pelo usuário.
- [x] Entradas virtuais B3 passam a usar fechamento recente já recebido, sem reutilizar preço da decisão antiga; uma entrada por ativo/carteira no pregão e transparência sobre atraso do preço.
- [x] Encerramento automático das carteiras virtuais B3 no pregão regular, sem alterar o desfecho causal do Engine nem reescrever decisões históricas.
- [x] Saída ativa das simulações virtuais B3: stop/alvo e proteção progressiva de lucro a partir de +1R observado em candles fechados, preservando o encerramento até o fim do pregão e os resultados passados.
- [x] Corrigir leitura integral do primeiro teste US e apresentar análise por status, série e benchmark do próprio ETF, sem novo replay.
- [x] Pesquisa US ETFs: primeira carga oficial de SPY/QQQ (2022-09-30 a 2023-09-29), importação e agregação 1m/15m/1h verificadas; replay histórico ainda não executado, aguardando decisão do usuário.
- [x] Estudo de padrões vencedores em 1h e 15m: comparação causal entre vencedoras e perdedoras, com custos e validação futura.
- [x] Etapa 9 — Paper trading automático e acompanhamento (MFE/MAE), incluindo duas carteiras que disputam todas as oportunidades e uma terceira exclusiva para aprovações do Engine 1.0, mantendo uma posição por ativo.
- [x] Resumo diário automático na tela Agora, separado por carteira em cada dia: aplicações, ativos, operações encerradas e resultado líquido no horário de Brasília.

- [x] Carteira Swing B3 (teste paralelo, só leitura): Aprovado 1h, sem zeragem, limite 10 pregões, custo 0,06%, comparada ao intraday.
- [x] BBAS3, WEGE3, PRIO3, SUZB3, RENT3, ELET3 e SBSP3 adicionados à coleta B3, histórico baixado e Engine 1.0 rodado em teste histórico 1h.
- [ ] Etapa 10 — Backtesting com métricas por ativo, horário, regime e faixa de score.
- [ ] Etapa 11 — Dashboard de performance completo.
- [ ] Etapa 12 — Automação por agendamento.
- [ ] Etapa 13 — Alertas internos.
- [ ] Etapa 14 — Otimização de pesos / walk-forward.
- [ ] Etapa 15 — Machine Learning (somente se os dados justificarem).

## Forward Validation (Engine 1.0 congelado)
- [x] Engine 1.0 congelado em `engine_versions` (config completa, imutável)
- [x] Todo candidato marcado como `forward_validation` (sinais e rejeições)
- [x] Outcome Engine (`src/lib/outcome/engine.server.ts`): MFE, MAE, retornos por horizonte, stop x alvo, R, tempo até o desfecho
- [x] Shadow Trades para rejeitados, com critérios idênticos aos aprovados
- [x] Painel Filter Effectiveness: aprovados x rejeitados, calibração de score, protection, confiança, regime e timeframe
- [x] Card Validation Status no painel principal
- [x] Protected R com aviso de resultado contrafactual
- [x] Ciclo automático: cron de análise dispara o Outcome Engine; execução manual no Analytics Audit
- [x] Relatório simples de cada execução da Auditoria, visível na tela e disponível em PDF
- [x] Diagnóstico de Discriminação somente leitura: fatores e interações contra benchmarks do ativo e BOVA11, separados entre Desenvolvimento e OOS
- [x] Pesquisa inicial de sinais no Diagnóstico: força relativa causal contra BOVA11, volume anormal e interação pré-registrada, sem alterar os Engines.
- [x] Simulação financeira: R$ 100 por oportunidade, custos ajustáveis e comparação com ativo/BOVA11, sem alterar os Engines.
- [x] Pesquisa de viabilidade após custos na Simulação: três recortes pré-registrados de movimento, força relativa e volume, separados entre Desenvolvimento/OOS.

## Maturidade — somente leitura
- [x] Criar utilitários e testes de estágios.
- [x] Acrescentar página, menu e selos informativos.
- [x] Verificar testes completos, tipos e navegação com leituras reais e falhas isoladas.
