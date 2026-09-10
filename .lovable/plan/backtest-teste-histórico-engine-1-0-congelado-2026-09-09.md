# Backtest / Teste Histórico — Engine 1.0 congelado

## Análise antes de implementar (respostas ao que você pediu)

### O que já dá para reaproveitar (quase tudo)
- **Indicadores, regime, setups e scoring** são funções puras: recebem uma lista de candles e devolvem o resultado, sem consultar banco nem olhar o relógio. Podem ser reexecutados no passado exatamente como são hoje.
- **Outcome Engine** (stop, alvo, MFE, MAE, R, retorno por horizonte, tempo até desfecho) já observa apenas candles posteriores à decisão. Serve para o backtest sem alteração de regra.
- **Opportunity Episodes** (primary / continuation, Raw Signals vs Independent Opportunities) já existem e serão reutilizados.
- **Telas de auditoria, validação e filtro** já sabem ler as tabelas de decisão; o backtest grava nas mesmas estruturas, com etiqueta própria.

### O que precisa ser criado
1. Uma variante "como estava naquele momento" do orquestrador de análise: mesma sequência, mesmos pesos, mas com uma data de corte.
2. Etiqueta de coorte `backtest`, separada de forward e historical, em todas as contagens.
3. Tabela de execução do backtest (progresso, período, filtros) e a tela nova.

### Riscos de look-ahead que existem hoje (e como serão bloqueados)
| Risco | Situação atual | Correção no backtest |
|---|---|---|
| Candles futuros | Carrega sempre os 900 candles mais recentes | Carrega só candles com data ≤ instante simulado |
| Candle em formação | Usa `agora` para decidir o que fechou | Usa o instante simulado |
| Estatística do setup (N, win rate, expectancy, Confidence Grade) | Calculada sobre todo o histórico disponível no banco | Calculada só sobre os candles anteriores ao instante simulado |
| Eventos econômicos | Janela "agora até +24h" | Sem base histórica confiável: o fator fica **explicitamente marcado como não avaliado** no backtest, nunca aproximado |
| Parâmetros | Lê configurações atuais, que podem ter mudado | Lê a configuração congelada da versão 1.0 |
| Contaminação da Forward Validation | O Outcome Engine adota qualquer decisão nova como forward | Decisões de backtest recebem coorte própria e ficam fora do N forward |

### Quanto histórico existe hoje
- **Diário (1d):** ~500 candles por ativo, de setembro/2024 a setembro/2026. Suficiente para um teste com sentido.
- **1 hora:** 191 candles (03/08 a 09/09/2026) — cerca de 5 semanas.
- **15 minutos:** 758 candles, mesmo período curto.

A tela vai mostrar isso antes de rodar e avisar que 15m e 1h ainda não têm histórico para conclusão séria.

### Limitação do provedor
O Yahoo entrega histórico intradiário curto (semanas, não anos) e já apresentou barras de preenchimento. Isso limita estruturalmente o backtest intradiário. O diário é confiável. Um provedor secundário continua sendo o caminho para backtest intradiário longo — fora do escopo desta entrega.

## O que será construído

### Motor
- `src/lib/backtest/replay.server.ts`: percorre candle a candle, em ordem cronológica, por ativo e timeframe. Em cada candle fechado: indicadores → regime → setup → Opportunity Score → Protection Score → Risk Gate → grava decisão. Nunca calcula o futuro antes.
- Aquecimento automático: o motor carrega os candles anteriores necessários para formar os indicadores; eles não contam como oportunidades do período testado, e você não configura nada.
- Nenhum peso, limite, regra ou indicador do Engine 1.0 é alterado. Se um componente não puder ser reproduzido no passado (caso dos eventos econômicos), ele aparece como limitação declarada, não como aproximação.

### Armazenamento e coortes
- Decisões de backtest gravadas nas tabelas existentes com `analysis_mode = 'backtest'` e ligadas à execução.
- `sample_cohort` passa a aceitar `backtest`, atribuído pela origem da decisão e não pela data de inserção.
- O Outcome Engine e as telas de Forward Validation, Prontidão, Filtro e Painel passam a ignorar explicitamente a coorte de backtest. Nenhum resultado histórico entra no N da validação prospectiva.
- Aprovados e rejeitados são acompanhados com os mesmos critérios; rejeitados viram Shadow Trades históricos.

### Tela nova "Teste Histórico"
Fluxo: escolher período → escolher ativos e timeframes → ver estimativa de candles → executar → acompanhar progresso → ler resultado.
- Atalhos: últimos 3, 6, 12 meses e todo o histórico.
- Escolha de qualidade dos dados: todos os dados válidos, ou somente dados de boa qualidade (usando as marcações de fresh/stale e as anotações de dado contaminado já existentes).
- Reserva de período fora da amostra: um trecho final que só mede resultado.
- Progresso em linguagem simples: carregando candles, reconstruindo indicadores, simulando decisões, calculando desfechos, agrupando oportunidades, gerando relatório.
- Erros em português, detalhe técnico só nos registros do sistema.

### Resultado
No topo, uma resposta direta: **o Engine 1.0 apresentou vantagem histórica?** Com três saídas honestas possíveis: sim, não, ou amostra insuficiente. Abaixo, lado a lado APROVADAS × REJEITADAS: oportunidades independentes, win rate, expectancy, profit factor, R médio, MFE médio, MAE médio, drawdown, Protected R e tamanho da amostra. Expectancy negativa ou aprovados piores que rejeitados aparecem em destaque, sem suavização.

Quebras por ativo, timeframe, setup, direção, regime, faixa de Opportunity Score, faixa de Protection Score e Confidence Grade.

Aviso fixo: **RESULTADO BRUTO — SEM CUSTOS DE EXECUÇÃO**. Custos não serão inventados; a estrutura fica preparada para incluí-los depois.

### Auditoria
Cada oportunidade histórica pode ser aberta na auditoria já existente: candle disponível naquele instante, indicadores, regime, setup, scores, decisão e desfecho posterior — permitindo conferir manualmente que o motor não enxergou o futuro.

## Notas técnicas
- Execução em blocos: cada chamada processa um lote de candles e devolve o progresso, para respeitar o limite de tempo do servidor; a tela continua automaticamente até concluir.
- Migração: nova tabela de execuções de backtest com RLS e GRANTs, coluna de vínculo nas tabelas de decisão, índices por coorte.
- Reuso direto de `indicators.ts`, `regime.ts`, `setups.ts`, `scoring.ts`, `outcome/engine.server.ts` e da lógica de episódios; nenhuma cópia de regra.
- O primeiro teste recomendado é o diário, período completo, com os últimos meses reservados como fora da amostra.
