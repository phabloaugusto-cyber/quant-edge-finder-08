# Estudo de padrões vencedores — 1h e 15m

## Objetivo
Investigar se as operações intradiárias lucrativas compartilham características observáveis antes da entrada, comparando-as com as operações que deram prejuízo, sem alterar os Engines 1.0 e 1.1.

## O que será construído
- Acrescentar à tela **Discriminação** um bloco separado **Padrões vencedores — 1h e 15m**.
- Começar pelo período de **1 hora** e apresentar **15 minutos** como comparação separada.
- Usar somente oportunidades primárias e concluídas do teste histórico congelado.
- Comparar vencedoras e perdedoras por direção, ativo, regime, setup e características técnicas já registradas no instante da decisão.
- Limitar a investigação a grupos previamente definidos: tendência/ADX, força relativa contra BOVA11, volume relativo, momentum, estrutura de preço e combinações simples já justificadas.
- Mostrar uma simulação de R$ 100 por ocorrência, antes e depois dos custos configurados, comparada ao próprio ativo e ao BOVA11.

## Leitura dos resultados
Para cada padrão, mostrar:
- quantidade de casos, vencedoras e perdedoras;
- taxa de acerto e resultado médio em R;
- lucro ou prejuízo bruto e após custos;
- retorno do próprio ativo e do BOVA11 na mesma janela;
- diferença contra essas alternativas;
- concentração por ativo e indicação clara de amostra pequena;
- classificação **descritivo**, **candidato para acompanhamento futuro** ou **sem evidência**.

## Regra metodológica principal
Os dados atuais têm **95 oportunidades de 1 hora e 506 de 15 minutos, todas no OOS**, sem casos intradiários no Desenvolvimento. Portanto:
- esse conjunto poderá levantar hipóteses, mas não será apresentado como validação independente;
- nenhum corte será ajustado repetidamente para procurar lucro;
- padrões encontrados serão congelados e acompanhados nos novos sinais futuros;
- somente a repetição futura, após custos, poderá confirmar um padrão.

## Segurança
- Usar como possíveis explicações somente informações existentes antes da entrada.
- Nunca usar resultado, saída, MFE ou MAE para definir um padrão; esses dados servem apenas para avaliar depois.
- Não alterar motores, scores, regras, decisões, resultados históricos ou automação.
- Não criar Engine 1.2 nem recomendar investimento.

## Validação
- Confirmar os totais: 95 casos em 1h e 506 em 15m.
- Confirmar zero uso de informação posterior à decisão.
- Conferir os cálculos financeiros contra a Simulação existente.
- Testar a leitura em computador e celular.
