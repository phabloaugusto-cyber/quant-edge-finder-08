# Quantified Edge

Quero criar uma plataforma completa de inteligência para análise de mercados financeiros e oportunidades de trade.

IMPORTANTE: eu não sou programador. Portanto, quero que o projeto seja desenvolvido priorizando ao máximo recursos que possam ser criados, mantidos, configurados e evoluídos diretamente pela Lovable, usando principalmente Lovable, Supabase, banco PostgreSQL, Edge Functions, APIs externas e os demais recursos disponíveis dentro desse ecossistema.

Não quero criar inicialmente um backend externo em Python ou qualquer estrutura que exija que eu opere servidores, execute comandos manualmente ou edite código para manter o sistema funcionando.

Somente se, no futuro, alguma função específica realmente atingir uma limitação técnica comprovada da Lovable/Supabase, essa função isolada poderá ser migrada para uma tecnologia externa. Até lá, quero tentar realizar o máximo possível — idealmente tudo — dentro da Lovable.

OBJETIVO DO SISTEMA

Não quero uma ferramenta que prometa prever o futuro ou garantir lucro.

Quero desenvolver uma plataforma quantitativa que analise uma grande quantidade de informações do mercado simultaneamente para identificar situações em que exista uma vantagem estatística favorável.

O objetivo central deve ser:

REDUZIR OPERAÇÕES RUINS.

O sistema deve ser tão preparado para recomendar:

NÃO OPERAR

quanto para identificar uma possível oportunidade.

A pergunta principal da plataforma não deve ser:

“Esse ativo vai subir ou cair?”

A pergunta deve ser:

“Nas condições atuais, existe evidência estatística suficiente para assumir esse risco?”

O sistema deve trabalhar com probabilidades, estatística, histórico, risco, retorno esperado e qualidade da oportunidade.

PRINCÍPIO FUNDAMENTAL

Nenhum indicador isolado deve gerar uma recomendação.

O sistema deverá analisar diversos fatores independentes e produzir uma avaliação combinada.

Quero criar um sistema de pontuação de 0 a 100.

Exemplo:

PETR4

Tendência: 82/100
Momentum: 74/100
Volume: 79/100
Volatilidade: 68/100
Força relativa: 76/100
Estrutura de preço: 81/100
Contexto do mercado: 70/100
Modelo estatístico: 77/100
Qualidade histórica do setup: 84/100

SCORE FINAL: 78/100

Mas o score sozinho não deve determinar uma operação.

Depois dele deverá existir uma segunda camada chamada:

RISK ENGINE

e uma terceira camada:

TRADE FILTER / RISK GATE.

CLASSIFICAÇÃO FINAL

O sistema poderá apresentar, por exemplo:

85–100 — OPORTUNIDADE EXCEPCIONAL

75–84 — OPORTUNIDADE FORTE

65–74 — OPORTUNIDADE MODERADA / OBSERVAR

55–64 — INDEFINIDO

abaixo de 55 — NÃO OPERAR

Esses valores devem ser inicialmente configuráveis pelo administrador e poderão ser modificados futuramente conforme os backtests mostrarem resultados melhores.

Não quero esses números engessados no código.

Quero uma área de configurações onde eu consiga alterar pesos, limites e parâmetros sem precisar programar.

PRIMEIRA VERSÃO

Na primeira versão quero priorizar análise quantitativa tradicional, não inteligência artificial pesada.

Quero primeiro provar que os dados e regras realmente possuem algum poder estatístico.

A plataforma deverá trabalhar inicialmente com:

candles OHLCV;

preço;

volume;

liquidez;

volatilidade;

médias móveis;

RSI;

MACD;

ATR;

ADX;

Bollinger Bands;

momentum;

distância de médias;

volume relativo;

máximas e mínimas;

suportes;

resistências;

força relativa;

tendência em diferentes timeframes;

comportamento do índice;

comportamento do setor, quando disponível;

correlação;

horário da operação;

dia da semana;

volatilidade do mercado;

relação risco/retorno.

Não quero simplesmente mostrar esses indicadores.

Quero que eles alimentem o motor de análise.

ANÁLISE MULTITIMEFRAME

O sistema deverá analisar diferentes períodos simultaneamente.

Exemplo:

5 minutos
15 minutos
1 hora
4 horas
Diário

Quero verificar situações como:

Tendência diária positiva
Tendência de 4h positiva
Tendência de 1h positiva
15 minutos em correção
5 minutos apresentando possível retomada

Isso poderá gerar uma oportunidade diferente de simplesmente olhar um indicador isoladamente.

DETECTOR DE REGIME DE MERCADO

Quero uma camada específica para identificar em que tipo de mercado estamos.

O sistema poderá classificar o ambiente como:

tendência forte de alta;

tendência moderada de alta;

tendência forte de baixa;

tendência moderada de baixa;

mercado lateral;

baixa volatilidade;

alta volatilidade;

volatilidade extrema;

possível reversão;

mercado indefinido.

As estratégias utilizadas pelo sistema deverão poder ter desempenho diferente dependendo do regime.

Uma estratégia que funciona bem em tendência não deve necessariamente ser usada em mercado lateral.

SETUPS

Quero que o sistema permita criar diferentes setups.

Cada setup deverá possuir regras próprias.

Exemplo:

SETUP 01 — Continuação de tendência

SETUP 02 — Pullback

SETUP 03 — Rompimento

SETUP 04 — Reversão

SETUP 05 — Momentum

SETUP 06 — Mean Reversion

O sistema deve registrar o histórico de cada setup individualmente.

Quero descobrir quais realmente funcionam e quais devem ser eliminados.

BACKTEST

Essa é uma das partes mais importantes do projeto.

Quero que a própria plataforma consiga testar as regras usando dados históricos.

Para cada estratégia quero visualizar:

Número de ocorrências

Número de operações

Taxa de acerto

Taxa de erro

Ganho médio

Perda média

Maior ganho

Maior perda

Payoff médio

Expectancy

Profit Factor

Retorno acumulado

Maximum Drawdown

Sharpe Ratio, quando aplicável

Sortino Ratio, quando aplicável

Sequência máxima de ganhos

Sequência máxima de perdas

Resultados por ativo

Resultados por horário

Resultados por dia da semana

Resultados por regime de mercado

Resultados por volatilidade

Resultados por score

Quero principalmente descobrir se scores maiores realmente produzem resultados melhores.

Por exemplo:

Score 50–59
Score 60–69
Score 70–79
Score 80–89
Score 90–100

O sistema deve comparar o desempenho de cada faixa.

EXPECTATIVA MATEMÁTICA

Quero que a plataforma calcule expectativa matemática.

Não quero focar somente na porcentagem de acerto.

Uma estratégia com 45% de acerto pode ser excelente se ganhar muito mais quando acerta do que perde quando erra.

Portanto, o sistema deve considerar:

probabilidade de ganho;

ganho médio;

probabilidade de perda;

perda média;

custos;

spread, quando possível;

slippage estimado, quando aplicável.

E calcular o valor esperado da operação.

RISCO/RETORNO

Antes de uma oportunidade ser considerada válida, deverá ser analisada a relação entre:

risco possível;

retorno potencial;

probabilidade estimada.

O sistema deverá poder bloquear operações em que a relação risco/retorno não seja suficientemente favorável.

RISK ENGINE

Quero uma camada independente dedicada ao risco.

Ela deverá analisar:

volatilidade;

ATR;

distância do stop;

distância do alvo;

risco/retorno;

drawdown atual da estratégia;

quantidade de perdas consecutivas;

correlação entre posições;

exposição total;

qualidade do sinal;

liquidez;

condições anormais do mercado.

Mesmo que o restante da plataforma encontre uma possível oportunidade, o Risk Engine deverá poder rejeitá-la.

RISK GATE

Depois de todos os modelos e regras, deverá existir uma barreira final.

Exemplo:

ANÁLISE:

COMPRA

Confiança: 81/100

Mas:

RISK GATE:

OPERAÇÃO BLOQUEADA

Motivo:

Volatilidade anormal.

Ou:

Relação risco/retorno insuficiente.

Ou:

Modelos apresentando divergência excessiva.

Ou:

Dados insuficientes.

Ou:

Mercado classificado como extremamente instável.

Ou:

Setup apresenta desempenho histórico ruim nesse regime.

Quero que o sistema explique claramente por que uma oportunidade foi aprovada ou recusada.

NÃO OPERAR É UMA DECISÃO

Essa característica deve ser tratada como fundamental.

Não quero que a plataforma fique procurando operações somente para ter algo para mostrar.

Se nenhuma oportunidade for suficientemente boa, o dashboard deverá dizer claramente:

NENHUMA OPORTUNIDADE DE ALTA QUALIDADE NO MOMENTO.

Isso é considerado um resultado válido e desejável.

REGISTRO DE TODAS AS PREVISÕES

Quero evitar qualquer tipo de viés retrospectivo.

Quando o sistema gerar um sinal, ele deve ser gravado imediatamente no banco.

Registrar:

Data

Horário

Ativo

Preço naquele momento

Direção esperada

Score

Todos os subscores

Setup identificado

Regime de mercado

Stop estimado

Alvo estimado

Risco/retorno

Probabilidade estimada

Indicadores utilizados

Versão do algoritmo

Decisão do Risk Engine

Decisão do Risk Gate

E qualquer outra informação importante.

Depois, esses dados NÃO devem ser modificados para favorecer o resultado.

O sistema deverá posteriormente verificar o que realmente aconteceu.

RESULTADO REAL

Depois do período definido, quero comparar:

PREVISÃO

versus

RESULTADO REAL.

Isso deve permitir descobrir:

Onde o sistema acerta.

Onde erra.

Em quais ativos funciona melhor.

Em quais ativos funciona pior.

Em quais horários funciona melhor.

Quais setups funcionam.

Quais setups não funcionam.

Quais regimes favorecem cada estratégia.

Se scores altos realmente representam maior probabilidade de sucesso.

PAPER TRADING

Inicialmente não quero executar dinheiro real.

Quero criar um sistema de PAPER TRADING.

Quando uma oportunidade for aprovada, o sistema poderá criar automaticamente uma operação simulada.

Registrar:

entrada simulada;

stop;

alvo;

quantidade simulada;

risco;

resultado;

tempo da operação;

máxima excursão positiva;

máxima excursão negativa.

Depois o sistema deverá produzir estatísticas dessas operações simuladas.

A primeira grande meta será provar que o sistema possui vantagem estatística antes de qualquer possibilidade de integração com corretora.

WALK-FORWARD E OUT-OF-SAMPLE

Quero tomar cuidado extremo com overfitting.

Não quero criar uma estratégia perfeita no passado e inútil no futuro.

Sempre que possível, organizar os dados em:

TREINAMENTO

VALIDAÇÃO

TESTE FORA DA AMOSTRA.

Quero também evoluir futuramente para WALK-FORWARD ANALYSIS.

O objetivo é descobrir estratégias robustas, e não estratégias que simplesmente foram ajustadas ao histórico.

VERSIONAMENTO DO ALGORITMO

Toda mudança nas regras deverá gerar uma nova versão.

Exemplo:

Engine 1.0

Engine 1.1

Engine 1.2

Engine 2.0

Assim poderemos comparar:

Versão 1.0 teve qual desempenho?

Versão 1.1 melhorou?

Versão 1.2 piorou?

Não quero que alterações destruam o histórico anterior.

SCORE DINÂMICO

Inicialmente poderemos estabelecer pesos manualmente.

Exemplo:

Tendência 20%

Momentum 15%

Volume 15%

Volatilidade 10%

Estrutura 15%

Contexto 10%

Histórico do setup 15%

Mas esses pesos deverão ser editáveis.

E futuramente quero que o próprio sistema consiga identificar, com base no histórico, quais fatores têm maior capacidade de explicar resultados positivos.

ENSEMBLE

Quero estruturar o projeto desde o início para permitir vários modelos independentes.

Exemplo:

Modelo de tendência

Modelo de momentum

Modelo de volume

Modelo de volatilidade

Modelo de estrutura

Modelo estatístico

Modelo de regime

Modelo de contexto

No futuro:

Modelo de Machine Learning

Cada modelo deverá retornar sua própria pontuação.

Depois um motor de Ensemble combinará os resultados.

CONFIANÇA

Além do Score, quero um Confidence Score.

Não quero tratar uma análise baseada em poucos dados da mesma forma que uma análise baseada em centenas ou milhares de ocorrências históricas.

A confiança poderá considerar:

quantidade de ocorrências;

consistência histórica;

divergência entre modelos;

qualidade dos dados;

regime;

volatilidade;

resultado dos backtests.

EXPLICABILIDADE

Toda análise precisa ser compreensível para uma pessoa que não programa.

Exemplo:

PETR4

SCORE: 81/100

CLASSIFICAÇÃO:

OPORTUNIDADE FORTE

Principais fatores positivos:

tendência diária favorável;

aumento relevante de volume;

momentum positivo;

rompimento confirmado;

setup apresentou 61% de sucesso em situações semelhantes;

relação risco/retorno de 1:2,6.

Pontos de atenção:

volatilidade acima da média;

mercado geral neutro.

RISK ENGINE:

APROVADO.

O sistema não deve apenas exibir números sem explicar o significado deles.

DASHBOARD PRINCIPAL

Quero um dashboard moderno, premium, profissional e muito fácil de entender.

Na tela inicial quero visualizar:

MERCADO AGORA

REGIME ATUAL

OPORTUNIDADES ENCONTRADAS

TOP OPORTUNIDADES

ATIVOS EM OBSERVAÇÃO

OPERAÇÕES SIMULADAS ABERTAS

ÚLTIMOS SINAIS

PERFORMANCE DO SISTEMA

DRAWDOWN ATUAL

ACURÁCIA RECENTE

EXPECTANCY

PROFIT FACTOR

RISCO DO MERCADO

RANKING DE OPORTUNIDADES

Quero uma tabela/ranking como:

PETR4 — 84

VALE3 — 81

ITUB4 — 76

BBDC4 — 69

WEGE3 — 57

Com filtros por:

mercado;

ativo;

score;

setup;

direção;

regime;

timeframe;

risco;

confiança.

PÁGINA DO ATIVO

Cada ativo deverá possuir uma página completa.

Mostrar:

Preço

Variação

Volume

Gráfico

Tendência

Indicadores

Score atual

Histórico do score

Regime

Setup detectado

Risco

Probabilidade estimada

Risco/retorno

Sinais anteriores

Desempenho histórico do sistema naquele ativo

Resultados dos setups naquele ativo.

PÁGINA DE PERFORMANCE

Quero acompanhar se o sistema está realmente funcionando.

Mostrar:

Equity Curve simulada

Retorno acumulado

Drawdown

Expectancy

Profit Factor

Taxa de acerto

Payoff

Resultado por mês

Resultado por ativo

Resultado por setup

Resultado por regime

Resultado por score

Resultado por timeframe.

ÁREA DE ADMINISTRAÇÃO

Como não sou programador, isso é essencial.

Quero conseguir pelo painel:

adicionar ativos;

remover ativos;

ativar/desativar estratégias;

alterar pesos;

alterar limites de score;

alterar parâmetros;

configurar indicadores;

alterar stop;

alterar alvo;

alterar risco máximo;

alterar filtros;

selecionar timeframes;

configurar APIs;

visualizar erros;

visualizar logs;

executar testes;

ativar ou desativar funcionalidades.

Quero depender o mínimo possível de alteração manual de código.

LOGS E SAÚDE DO SISTEMA

Crie uma área chamada:

SYSTEM HEALTH.

Mostrar:

API funcionando?

Última atualização dos dados

Último candle recebido

Banco funcionando?

Edge Functions funcionando?

Última análise executada

Quantidade de erros

Erros recentes

Tempo de resposta

Ativos sem atualização

Jobs que falharam.

Se algo parar de funcionar, quero conseguir identificar visualmente sem precisar entrar no código.

APIs

Crie a arquitetura permitindo integração com provedores externos de dados financeiros.

Não acople todo o sistema permanentemente a uma única API.

Crie uma camada de abstração para que no futuro possamos trocar de provedor sem reconstruir a plataforma inteira.

As chaves de API devem ser armazenadas com segurança e nunca expostas no frontend.

BANCO DE DADOS

Estruture corretamente o Supabase/PostgreSQL.

Crie tabelas adequadas para:

users

assets

candles

market_data

indicators

market_regimes

strategies

strategy_versions

setups

signals

signal_scores

signal_factors

risk_analysis

paper_trades

trade_results

backtests

backtest_results

performance_metrics

system_logs

system_settings

alerts

data_providers

E outras tabelas que sejam tecnicamente necessárias.

Não é obrigatório seguir exatamente esses nomes caso uma arquitetura melhor seja identificada.

PERFORMANCE DO BANCO

Não quero salvar dados de forma desorganizada.

Use índices adequados.

Evite duplicação desnecessária.

Pense desde o início que poderemos ter milhões de candles no futuro.

Sempre que possível, os cálculos devem ser eficientes.

AUTOMAÇÃO

Quero que a plataforma funcione automaticamente depois de configurada.

Exemplo:

Buscar novos dados.

↓

Atualizar candles.

↓

Calcular indicadores.

↓

Identificar regime.

↓

Executar estratégias.

↓

Calcular scores.

↓

Executar Risk Engine.

↓

Executar Risk Gate.

↓

Registrar sinais.

↓

Criar paper trades quando apropriado.

↓

Atualizar resultados.

↓

Atualizar estatísticas.

Tudo isso deve ocorrer sem depender de eu apertar manualmente um botão a cada análise.

Ao mesmo tempo, quero botões administrativos para executar processos manualmente quando necessário.

ALERTAS

Quero futuramente permitir alertas.

Exemplo:

“PETR4 atingiu Score 84.”

“Nova oportunidade classificada como forte.”

“Risk Gate bloqueou operação por volatilidade.”

“Setup X perdeu eficiência nas últimas operações.”

“Sistema atingiu drawdown acima do limite.”

Inicialmente podemos ter alertas internos no próprio sistema.

Depois poderemos adicionar outros canais.

SEGURANÇA

Implemente:

autenticação;

Row Level Security;

proteção das chaves de API;

validação de dados;

proteção das funções;

controle administrativo;

tratamento de erros;

logs.

NÃO EXECUTAR ORDENS REAIS INICIALMENTE

Não quero que a primeira versão envie ordens para corretoras.

Primeiro quero:

COLETAR

↓

ANALISAR

↓

GERAR SINAIS

↓

SIMULAR

↓

MEDIR

↓

VALIDAR.

Somente depois que tivermos uma quantidade relevante de resultados poderemos avaliar qualquer integração com corretora.

INTERFACE

Quero visual:

dark premium;

moderno;

sofisticado;

minimalista;

com aparência de terminal financeiro profissional;

mas mais fácil de entender que ferramentas tradicionais de trading.

Quero que uma pessoa consiga rapidamente saber:

O mercado está bom?

Há alguma oportunidade?

Qual é a melhor?

Por que ela é considerada boa?

Qual o risco?

Como o sistema vem se saindo?

MOBILE

O sistema deve funcionar perfeitamente em computador e celular.

Quero abordagem responsiva e mobile-first onde fizer sentido.

PRINCÍPIO DE DESENVOLVIMENTO

Muito importante:

NÃO quero que você simplifique uma funcionalidade importante apenas porque seria mais fácil usar uma tecnologia externa.

Antes de sugerir Python, servidor externo ou outro backend, tente encontrar uma solução usando:

Lovable

Supabase

PostgreSQL

Edge Functions

Scheduled Functions / Cron

APIs

recursos nativos disponíveis.

Somente se houver uma limitação técnica concreta, explique:

Qual função chegou ao limite.

Por que não é adequado continuar executando-a na Lovable/Supabase.

Qual seria a menor parte possível que precisaria ser externalizada.

O restante do sistema deve continuar dentro da Lovable.

DESENVOLVIMENTO EM ETAPAS

Não quero que tente construir tudo de uma vez de maneira desorganizada.

Construa a arquitetura pensando no sistema completo, mas implemente em etapas.

ETAPA 1

Estrutura do projeto, banco, autenticação, ativos e dados de mercado.

ETAPA 2

Candles e indicadores.

ETAPA 3

Score quantitativo.

ETAPA 4

Detector de regime.

ETAPA 5

Setups e estratégias.

ETAPA 6

Risk Engine.

ETAPA 7

Risk Gate.

ETAPA 8

Registro imutável dos sinais.

ETAPA 9

Paper Trading.

ETAPA 10

Backtesting.

ETAPA 11

Dashboard de performance.

ETAPA 12

Automação.

ETAPA 13

Alertas.

ETAPA 14

Otimização dos modelos.

ETAPA 15

Somente futuramente, se os dados justificarem, Machine Learning.

PRIMEIRA IMPLEMENTAÇÃO

Comece agora pela arquitetura base.

Antes de criar telas aleatórias, pense no fluxo completo de dados e nas relações entre as tabelas.

Depois implemente a primeira estrutura funcional.

Quero evoluir módulo por módulo, fazendo testes a cada etapa.

Não remova funcionalidades que já estejam funcionando ao implementar uma etapa seguinte.

Preserve compatibilidade com o que já foi desenvolvido.

Quando precisar alterar uma parte existente, faça a alteração de maneira incremental.

RESULTADO QUE QUERO ALCANÇAR

Quero chegar a uma plataforma que consiga responder:

“Existem boas oportunidades neste momento?”

E não simplesmente:

“Qual ativo está subindo?”

Quero que ela encontre situações em que:

a probabilidade histórica seja favorável;

o risco seja controlado;

o retorno potencial compense o risco;

os diferentes modelos concordem;

o regime seja adequado;

e os dados históricos sustentem a decisão.

Se essas condições não existirem:

NÃO OPERAR.

Esse deve ser um dos resultados mais importantes do sistema.

A prioridade absoluta não será operar mais.

Será:

OPERAR MELHOR.

E conseguir demonstrar estatisticamente, através de dados históricos e paper trading, se o sistema realmente está reduzindo decisões ruins.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://quant-edge-finder-08.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/1eb34e50-a3b5-4a1c-8592-e13b75df9ac4).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
