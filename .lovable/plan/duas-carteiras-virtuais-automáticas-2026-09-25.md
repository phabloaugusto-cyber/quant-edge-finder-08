# Duas carteiras virtuais automáticas

## Objetivo
Acompanhar, dia após dia e sem dinheiro real, se o sistema consegue escolher a melhor oportunidade disponível em cada ativo — mesmo quando ela foi rejeitada pelo filtro atual.

## O que será construído
- Duas carteiras virtuais paralelas, com **R$ 100 teóricos por operação**:
  1. **Maior Opportunity Score:** escolhe a maior nota principal disponível naquele ciclo.
  2. **Ranking transparente:** combina apenas informações existentes no momento da decisão: Opportunity Score, Protection Score, confiança/amostra e relação risco-retorno.
- As duas carteiras considerarão **todas as oportunidades**, aprovadas e rejeitadas.
- Cada carteira poderá manter **somente uma operação aberta por ativo**. Novos sinais do mesmo ativo serão ignorados até o encerramento da posição daquela carteira.
- Empates serão resolvidos por uma ordem fixa e auditável, sem olhar resultados posteriores.
- Cada escolha guardará a nota, posição no ranking, critérios usados, origem aprovada/rejeitada, entrada, stop, alvo e horário exato.
- O acompanhamento usará o Outcome Engine já existente para copiar o desfecho, sem recalcular ou alterar decisões históricas.

## Tela
- Reutilizar a tela **Vale a pena agora?**, sem criar nova página.
- Mostrar lado a lado as duas carteiras, suas posições abertas e as últimas operações concluídas.
- Exibir por operação: ativo, compra/venda, origem, preço, stop, alvo, R$ 100 inicial, resultado bruto, custos estimados, resultado líquido e motivo da escolha.
- Mostrar o acumulado de cada carteira: destinado, valor final, lucro/prejuízo, acertos, perdas e quantidade concluída.
- Deixar explícito que “melhor” significa **melhor pelo critério pré-definido**, ainda não comprovado como lucrativo, e que não é recomendação de investimento.

## Automação e segurança metodológica
- Executar a seleção automaticamente após cada análise agendada ou manual.
- Persistir cada escolha em uma tabela própria, separada dos paper trades atuais e dos Engines 1.0/1.1.
- Impedir duplicação por candidato e sobreposição por ativo/carteira no próprio banco.
- Aplicar os mesmos custos conservadores já usados na Simulação: corretagem R$ 0, taxas 0,03% por lado, spread 0,10% e diferença de execução 0,10%.
- Nunca usar resultado futuro, MFE, MAE ou desfecho no ranking.
- Não alterar Engine 1.0, Engine 1.1, Risk Gate, scores, decisões, backtests, Forward Validation ou paper trades existentes.

## Ranking transparente
- Normalizar e registrar separadamente os quatro componentes disponíveis antes da decisão.
- Usar pesos fixos e visíveis: 40% Opportunity Score, 25% Protection Score, 20% confiança/amostra e 15% relação risco-retorno.
- Dados ausentes não receberão nota positiva; o cálculo e suas limitações ficarão gravados em cada escolha.
- O ranking é uma hipótese prospectiva congelada, não uma otimização baseada nos resultados passados.

## Validação
- Confirmar que aprovadas e rejeitadas entram na disputa.
- Confirmar que cada carteira abre no máximo uma posição por ativo.
- Reexecutar o mesmo ciclo e verificar que não duplica escolhas.
- Conferir abertura e encerramento com os timestamps e preços originais.
- Testar a tela em computador e celular e verificar a atualização automática.
