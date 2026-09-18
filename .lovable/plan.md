# Simulação de investimentos

## Objetivo
Criar uma nova tela que transforme os resultados históricos já registrados em valores simples: quanto R$ 100 teriam virado, quanto foi ganho ou perdido e qual foi o impacto dos custos.

## O que será construído
- Nova opção **Simulação** no menu, sem alterar os Engines 1.0 e 1.1 nem qualquer decisão histórica.
- Seleção de um teste histórico já concluído e do grupo a simular: aprovadas, rejeitadas ou ambas para comparação.
- Cálculo com **R$ 100 independentes por oportunidade concluída**, sem reinvestimento e sem sobreposição de saldo.
- Custos conservadores preenchidos por padrão e ajustáveis na própria tela: corretagem por ordem, taxas percentuais, spread e diferença estimada de execução.
- Resultado direto: total destinado, valor final, lucro/prejuízo bruto, custos, lucro/prejuízo após custos, retorno médio, vitórias e perdas.
- Comparação com comprar e manter o próprio ativo e com BOVA11 quando houver dados correspondentes.
- Separação obrigatória entre Desenvolvimento e OOS, além de detalhamento por ativo e timeframe.
- Avisos explícitos de que impostos, dividendos e custos reais particulares não estão incluídos e que a simulação não é recomendação de investimento.

## Regras de cálculo
- Usar somente oportunidades independentes e concluídas do teste selecionado; continuações ficam fora.
- Quantidade fracionária teórica: R$ 100 ÷ preço de entrada, para comparar oportunidades igualmente.
- Resultado bruto: quantidade × diferença entre saída e entrada, respeitando compra ou venda.
- Custos: entrada e saída, incluindo os valores configurados; a diferença de execução reduz entrada e saída de forma conservadora.
- Benchmarks usam a mesma janela temporal da operação e os fechamentos históricos disponíveis.
- Nenhum dado, resultado histórico ou decisão será regravado.

## Validação
- Conferir os totais contra as operações históricas usadas.
- Verificar a tela em celular e computador, incluindo alteração dos custos e troca do teste/grupo.
