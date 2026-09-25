# Resumo diário na tela Agora

## Objetivo
Adicionar ao final da tela Agora um resumo automático de cada dia, mostrando de forma simples o que as carteiras fizeram e qual foi o resultado.

## O que será mostrado
- Data do resumo, com o dia mais recente primeiro.
- Quantas operações virtuais foram iniciadas e quanto foi aplicado.
- Quais ativos receberam investimento e em qual carteira.
- Quantas operações terminaram com lucro, prejuízo ou sem alteração.
- Resultado líquido diário, já com os custos estimados descontados.
- Operações ainda em andamento separadas das concluídas, para não apresentar resultado inexistente.

## Funcionamento
- O resumo será formado automaticamente com os registros das carteiras A, B e C.
- O dia seguirá o horário de Brasília.
- Não será necessário gerar relatório nem manter a tela aberta.
- Dias sem movimentação não criarão um resumo vazio.

## Garantias
- Nenhuma alteração nos Engines, decisões, critérios das carteiras ou valores históricos.
- Apenas a apresentação e organização dos dados já registrados serão ampliadas.

## Validação
- Conferir os cálculos do total aplicado e do resultado diário.
- Conferir a identificação de ativos e carteiras.
- Testar a leitura em telas grandes e pequenas.
