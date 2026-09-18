# Pesquisa inicial de sinais incrementais

## Objetivo
Adicionar ao **Diagnóstico de Discriminação** uma pesquisa separada dos Engines 1.0 e 1.1, usando as 944 oportunidades históricas concluídas. A pesquisa responderá se informações conhecidas no momento da decisão ajudam a superar o próprio ativo e o BOVA11.

## O que será construído
- Manter os Engines 1.0 e 1.1, decisões, pesos, filtros, histórico e operação automática totalmente inalterados.
- Reaproveitar o relatório atual e acrescentar uma seção **Pesquisa de sinais**, sem criar uma nova versão do motor.
- Registrar previamente apenas três hipóteses, com cortes fixos e explicação clara:
  1. força relativa direcional do ativo contra o BOVA11 nos 20 candles anteriores;
  2. volume relativo igual ou superior a 2 vezes a média de 20 candles;
  3. combinação conservadora das duas condições.
- Calcular cada informação somente com candles disponíveis até a decisão, preservando zero look-ahead.
- Separar rigorosamente Desenvolvimento e OOS pelo corte já congelado de 13/06/2026; o OOS servirá apenas para confirmar ou rejeitar o padrão.
- Mostrar, para cada hipótese e grupo de comparação: N, resultado médio em R, taxa de acerto, retorno da operação, retorno do próprio ativo, valor incremental, retorno do BOVA11, valor incremental contra o BOVA11 e intervalo de 95%.
- Informar de forma explícita se o resultado foi replicado no OOS, se a amostra é insuficiente e se não há evidência clara.
- Incluir controles de cobertura, auditoria temporal e limitações; dados setoriais e custos permanecerão marcados como indisponíveis, sem aproximação silenciosa.

## Interface
- A nova pesquisa ficará na tela existente **Discriminação**, em um bloco próprio e expansível.
- Um resumo leigo dirá quais hipóteses falharam, quais são apenas inconclusivas e quais, se houver, merecem validação futura.
- Nenhum resultado será apresentado como recomendação de compra.

## Detalhes técnicos
- Estender o relatório somente leitura existente e seus tipos.
- Calcular força relativa usando retornos passados do ativo e do BOVA11 no mesmo timeframe, com janela fixa de 20 candles encerrada no instante da decisão.
- Usar o `relative_volume` já congelado no snapshot da oportunidade, sem recalcular decisões.
- Não criar tabelas, não gravar resultados históricos e não executar otimização ou busca automática de combinações.
- Validar a tela em computador e celular e confirmar que a auditoria continua mostrando zero inconsistências temporais.

## Critério de conclusão
A pesquisa estará pronta quando a própria interface mostrar os três testes, Desenvolvimento e OOS separados, cobertura e limitações, permitindo decidir honestamente se alguma hipótese merece apenas validação prospectiva — nunca alteração automática do motor.
