# Conferência de doses

Os códigos principais são sequenciais (1, 2, 3); as doses recebem o código
do produto e um sufixo (1.1, 1.2). `family_number` é separado da chave do banco.
Os IDs, vínculos, movimentos de estoque e aplicações anteriores são preservados.

## Fórmulas implementadas

- Dose final por hectare: dose/ha positiva; quando ausente ou zero,
  dose/100 L × calda em L/ha ÷ 100. Duas bases positivas são sinalizadas na conferência.
- Quantidade da área: dose final × hectares da área.
- Estoque: ml → L e g → kg dividindo por 1.000; L, kg e unidades mantêm a escala.
  Uma unidade desconhecida exige conferência, sem conversão automática.
- Custo/ha: quantidade por hectare em L/kg/un × preço da mesma unidade.
- Custo da área: quantidade para a área em L/kg/un × preço.
- Data da aplicação: data de poda da área e ciclo + DAP. DAP negativo antecede a poda.

Quantidades e custos internos usam até seis casas decimais. A exibição monetária
usa duas casas; o custo da área não é calculado a partir do custo/ha já arredondado
em centavos. Campo vazio não equivale a preço zero. A calda da linha da métrica é
preservada ao selecionar uma dose do catálogo.

O navegador e o servidor usam `src/dose-calculations.mjs`. O servidor recalcula os
campos derivados ao salvar; valores derivados enviados pelo navegador não prevalecem.
Uma métrica antiga com dose divergente precisa ser conferida e salva antes da geração.
Aplicações já geradas mantêm seus snapshots e o histórico de consumo.

## Evidência e limites

`tests/fixtures/fito-week40.json` transcreve os valores do arquivo enviado pelo
usuário, “Texto colado.txt”, com 123 linhas da semana 40. As 123 doses finais
conferem. Há 102 custos comparáveis com produto, dose, unidade e preço identificados;
os 102 conferem após arredondamento em centavos. As outras 21 linhas não têm todos
esses dados para uma comparação de custo conclusiva.

No catálogo inicial, as 483 doses finais preenchidas conferem; 13 registros sem
dose final têm bases suficientes para calculá-la; outros 20 precisam de dados.

Esta é uma comparação de valores disponíveis, não uma certificação de todas as
fórmulas do Excel. O XLSX original do fito não estava disponível para inspecionar
fórmulas, referências e exceções. O importador lê resultados salvos pelo Excel,
preservando dose/custo de origem para comparação; ele não executa fórmulas Excel.

Na tela de métricas, **Conferir cálculos** mostra as doses, diferenças, quantidade
para a área e estoque, preços e custos. Valores ausentes ficam pendentes e os
totais incompletos são identificados como parciais. A conferência pode ser exportada.

Verificação: `node --test tests/*.test.mjs tests/*.integration.mjs` e
`node verify-catalog-browser.mjs` (Playwright Core e Chrome, com `CHROME_BIN`).
