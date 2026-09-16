# Diagnóstico de Discriminação

## Objetivo
Criar uma nova página autenticada, somente de leitura, chamada **Diagnóstico de Discriminação**, usando o backtest comparável já existente do Engine 1.0. A análise responderá se os fatores registrados na decisão distinguem resultados futuros depois de controlar o movimento do próprio ativo e do BOVA11.

## Base fixa e segurança metodológica
- Usar a execução Engine 1.0 de cinco anos já auditada, com 944 oportunidades primárias concluídas e corte OOS fixo em 13/06/2026.
- Excluir continuações/reforços das métricas principais e preservar todas as oportunidades ruins.
- Não alterar banco, engines, scores, regras, pesos, thresholds, setups, regimes, decisões, outcomes ou telas existentes.
- Calcular benchmarks apenas para avaliação posterior, usando o mesmo timeframe e a janela registrada entre sinal e saída.
- Manter R e percentuais separados; não apresentar somas de operações sobrepostas como retorno de carteira.
- Marcar IBOV como indisponível quando não houver candles, sem substituí-lo.

## Implementação
1. Criar uma função autenticada de relatório, somente leitura, que:
   - carregue todas as páginas de oportunidades do run fixo, evitando o limite de 1.000 registros;
   - carregue candles necessários por ativo, timeframe e BOVA11;
   - reconstrua retorno percentual da oportunidade, exposição passiva do ativo e benchmark BOVA11 na mesma janela;
   - extraia apenas fatores já persistidos no snapshot da decisão;
   - produza métricas por Desenvolvimento e OOS, sem usar OOS para selecionar fatores.
2. Definir grupos naturais e pré-especificados:
   - scores nas bandas já existentes;
   - ADX em `<20`, `20–24,99`, `≥25`;
   - RSI em faixas técnicas naturais;
   - demais numéricos em faixas semanticamente existentes no motor quando disponíveis;
   - categorias originais para direção, ativo, timeframe, regime, setup e decisão.
3. Avaliar fatores individuais e somente as interações solicitadas, com N, R médio/expectancy, win rate, retorno da operação, benchmarks, diferenças incrementais, MAE e MFE.
4. Aplicar critérios explícitos de classificação:
   - amostra pequena ou cobertura insuficiente → `DADOS INSUFICIENTES`;
   - sinal em desenvolvimento e mesma direção material no OOS → `EVIDÊNCIA PROMISSORA`;
   - sinal pequeno/instável → `EVIDÊNCIA FRACA` ou `SEM EVIDÊNCIA CLARA`;
   - inversão material no OOS → `EVIDÊNCIA EM SENTIDO OPOSTO`;
   - registrar separadamente `replicado`, `não replicado`, `sinal contrário` ou `insuficiente`.
5. Auditar ordem temporal e vínculos antes de classificar. Se houver violação, bloquear as conclusões e mostrar o problema.
6. Criar a página **Diagnóstico de Discriminação** com as 13 seções pedidas, tabelas expansíveis e linguagem simples, incluindo os três grupos prioritários e aprovadas/com ressalvas/rejeitadas.
7. Adicionar apenas um acesso no menu para a nova página; nenhuma página existente será modificada visualmente.

## Validação
- Confirmar contagens esperadas: Desenvolvimento 291, OOS 653, total 944.
- Confirmar indicadores temporais: decisões anteriores ao candle, observações anteriores à decisão, outcomes anteriores ao sinal e registros sem vínculo.
- Conferir que os benchmarks usam o mesmo ativo/timeframe e instantes registrados.
- Verificar a página em desktop e celular, incluindo tabelas e mensagens de dados insuficientes.
- Confirmar que a tela declara: “Esta análise é diagnóstica e não altera nenhuma versão do Engine.”

## Limitações exibidas
- Cobertura intradiária curta e diferente da diária.
- Operações temporalmente sobrepostas e concentração por ativo/timeframe.
- Retorno percentual do benchmark não é equivalente a R.
- Saída passiva no fechamento pode diferir de stop/alvo intrabar.
- Custos não incluídos e calendário econômico histórico indisponível.
- Associação histórica não prova causalidade; sem correção ampla para múltiplos testes, as interações permanecem descritivas.
