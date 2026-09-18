# Pesquisa de viabilidade após custos

## Objetivo
Usar a tela **Simulação** para testar, de forma separada dos Engines 1.0 e 1.1, se uma seleção menor de oportunidades com espaço financeiro suficiente consegue produzir resultado líquido positivo e superar o próprio ativo e o BOVA11.

## O que será construído
- Manter Engines, pesos, regras, decisões e resultados históricos totalmente inalterados.
- Acrescentar à tela **Simulação** um bloco expansível **Pesquisa para lucro**, sem criar um novo motor.
- Registrar antecipadamente apenas três recortes, sem procurar o melhor corte no passado:
  1. **Movimento economicamente viável:** alvo planejado igual ou superior a 3 vezes o custo total configurado da operação.
  2. **Viabilidade + força relativa:** condição anterior e ativo mais forte que o BOVA11 nos 20 candles anteriores à decisão.
  3. **Viabilidade + força relativa + volume:** condições anteriores e volume relativo igual ou superior a 2 vezes a média causal de 20 candles.
- Mostrar também o grupo sem cada condição, para evitar apresentar apenas o lado favorável.

## Leitura dos resultados
Para cada hipótese, mostrar separadamente **Desenvolvimento** e **OOS**:
- quantidade de operações e redução da frequência;
- capital destinado, lucro bruto, custos e lucro líquido;
- retorno líquido médio por operação;
- vitórias e perdas;
- resultado do próprio ativo e do BOVA11 nas mesmas janelas;
- diferença líquida contra essas alternativas;
- custo máximo suportável antes de zerar o lucro;
- indicação simples: replicou no OOS, não replicou ou amostra insuficiente.

## Regras de segurança metodológica
- Usar apenas oportunidades primárias e concluídas do teste histórico selecionado.
- Calcular todas as condições somente com dados disponíveis no instante da decisão.
- Nunca usar MFE, MAE, preço de saída ou resultado futuro para escolher uma oportunidade.
- Usar o corte Desenvolvimento/OOS já congelado no teste; o OOS apenas confirma ou rejeita.
- Não otimizar thresholds, testar centenas de combinações nem promover automaticamente qualquer hipótese.
- Um resultado positivo será descrito apenas como candidato a validação futura, nunca como promessa ou recomendação.

## Limitações explícitas
- A pesquisa usará os custos configurados na tela; impostos e dividendos continuarão fora.
- Liquidez financeira comparável e dados setoriais não existem nesta amostra e não serão aproximados.
- A entrada e a saída históricas não serão alteradas. Testar outra execução exigiria um replay causal separado e não fará parte desta etapa.
- Se uma hipótese tiver poucos casos, a tela mostrará **amostra insuficiente**, mesmo que o lucro observado seja positivo.

## Validação
- Conferir os totais contra a simulação atual e garantir que o grupo completo permaneça idêntico.
- Confirmar que mudanças nos custos recalculam o critério de viabilidade e todos os resultados.
- Verificar a tela em computador e celular, sem alterações nas demais páginas.
