# Engine 1.1 experimental e comparação com o Engine 1.0

## Objetivo
Criar uma versão experimental, congelada e separada do Engine 1.0, corrigindo apenas os problemas metodológicos confirmados pela auditoria. O Engine 1.0, suas decisões, Forward Validation, episódios e resultados existentes permanecerão intactos.

## Regras conservadoras do Engine 1.1

### 1. Histórico estatístico
- Preservar o limiar já existente de 10 ocorrências; nenhum novo limiar será criado.
- Classificar cada oportunidade em um destes estados imutáveis:
  - `SEM EVIDÊNCIA SUFICIENTE`: histórico ausente ou N < 10;
  - `EVIDÊNCIA NEGATIVA`: N ≥ 10 e expectancy ≤ 0;
  - `EVIDÊNCIA POSITIVA`: N ≥ 10 e expectancy > 0.
- Histórico insuficiente não será tratado como evidência negativa nem rejeitado no estágio estatístico.
- A confiança continuará reduzida pelo N pequeno. Se isso impedir aprovação, o motivo será falta de evidência, não “oportunidade ruim”.
- Histórico negativo com amostra suficiente continuará podendo bloquear, sem alterar pesos ou limiares.

### 2. Timeframe do setup
- Usar `setups.timeframes` como fonte de verdade.
- Detectar e avaliar um setup somente nos timeframes permitidos em seu cadastro.
- Gravar no snapshot: setup, timeframe analisado, lista permitida e resultado da validação.
- Não alterar os cadastros atuais.

### 3. Regime + direção
- Tornar o Engine 1.1 capaz de registrar e avaliar a chave composta `setup + regime + direção`.
- Preservar a compatibilidade geral de regime já cadastrada no setup.
- Como não existe hoje uma matriz confiável por direção, não inventar permissões nem bloqueios direcionais: registrar `SEM EVIDÊNCIA SUFICIENTE` para a regra específica por direção.
- Guardar essa distinção no snapshot para validação futura.

### 4. Suporte e resistência contextuais
- Registrar distância da barreira, direção, setup, timeframe e regime em contexto imutável.
- Não aplicar a penalização genérica do Engine 1.0 como se ela fosse válida para todos os contextos.
- Não criar regras específicas por setup/timeframe/regime a partir da mesma amostra auditada; enquanto não houver regra previamente validada, marcar a aplicação contextual como `SEM EVIDÊNCIA SUFICIENTE` e não usar esse fator para bloquear.
- Manter todos os demais fatores, pesos e thresholds do Protection Score sem alteração.

## Isolamento e auditabilidade
- Criar um núcleo de decisão próprio do Engine 1.1; o núcleo, scoring e orquestrador do Engine 1.0 não serão editados.
- Reutilizar somente funções neutras e puras: indicadores, classificação de regime, cálculo de outcomes e métricas.
- Congelar a configuração 1.1 antes do primeiro teste, incluindo políticas metodológicas e snapshot dos cadastros de setups.
- Manter o Engine 1.1 como experimental, sem ativá-lo no ciclo prospectivo, Paper Trades ou Forward Validation do Engine 1.0.
- Gravar decisões de replay com `engine_version = 1.1`, snapshots completos e coorte separada.
- Nenhum registro 1.0 será apagado, sobrescrito ou recalculado.

## Replay causal e comparação pareada
- Adaptar o replay existente para escolher explicitamente a versão congelada.
- Executar uma comparação pareada: dois testes com período, ativos, timeframes, qualidade e corte OOS idênticos, um para 1.0 e outro para 1.1.
- Parear oportunidades comuns por ativo, timeframe, candle, setup e direção.
- Mostrar também oportunidades exclusivas de uma versão, com o motivo estrutural — por exemplo, setup não permitido naquele timeframe.
- Preservar warm-up, candles fechados, estatísticas disponíveis naquele instante, outcomes somente posteriores, shadow trades, primárias e continuações.
- Manter DESENVOLVIMENTO e OOS separados e congelar o corte antes da execução.

## Interface existente
Na página **Teste Histórico**, adicionar somente:
- escolha entre “Engine 1.0” e “Comparar 1.0 × 1.1 experimental”;
- identificação clara da versão em cada execução;
- quadro comparativo com N, aprovadas, rejeitadas, win rate, expectancy, profit factor, R acumulado, MFE, MAE e drawdown;
- quatro grupos: ambos aprovaram, 1.0 aprovou/1.1 rejeitou, 1.0 rejeitou/1.1 aprovou e ambos rejeitaram;
- quebras por ativo, timeframe, direção, regime e setup, sempre com N;
- separação DESENVOLVIMENTO/OOS e aviso de comparação exploratória, sem declarar superioridade.

Nenhuma nova página e nenhum redesign.

## Dados
- Fazer apenas uma alteração aditiva para vincular as duas execuções pareadas do backtest.
- Reutilizar `candidate_outcomes` e seus campos de versão, resultados, episódios e snapshots.
- Preservar todas as políticas de acesso e permissões atuais.

## Validação
- Testes unitários do novo núcleo para os três estados históricos, filtro de timeframe, estado regime+direção e contexto de suporte/resistência.
- Teste de não regressão confirmando que o Engine 1.0 produz as mesmas decisões antes e depois.
- Auditoria de zero look-ahead: timestamps da decisão, observação e outcome; contexto multi-timeframe somente de candles fechados; estatística causal; ausência de mistura entre versões/coortes.
- Executar um teste exploratório pareado com o histórico disponível e apresentar números objetivos, inclusive se forem negativos ou inconclusivos.
- Não modificar regras depois de observar o resultado.

## Limitações que permanecerão explícitas
- Não haverá regra direcional específica de regime sem evidência previamente definida.
- Não haverá penalização contextual específica de suporte/resistência por setup sem validação independente.
- O calendário econômico histórico continuará não reproduzido, sem aproximação.
- A cobertura real continuará limitada ao histórico disponível, especialmente nos timeframes intradiários.
- O Engine 1.1 não será considerado validado por resultado histórico; a futura validação prospectiva exigirá decisão separada.
