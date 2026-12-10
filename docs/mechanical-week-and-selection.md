# Seleção de células e programação semanal

Na listagem de Fitossanitário, arrastar seleciona um intervalo retangular de células. O rodapé mostra quantidade, soma e média dos campos numéricos; códigos e datas não entram na soma. Ctrl+C copia o intervalo. Duplo clique, Enter ou F2 libera a edição. O campo Realização continua como caixa de seleção com salvamento automático.

A Pulverização mecânica abre na visão semanal, com parcelas nas linhas e segunda a domingo nas colunas. As células em verde apresentam produto e dose por hectare. A visão semanal é a única opção, alimentada pelas programações. A impressão usa um ícone de impressora; o XLSX tem cabeçalhos verdes, texto quebrado, larguras e alturas ajustadas, impressão em paisagem e linhas de grade ocultas.

## Referência e cálculo

Regras conferidas no arquivo `NATAN JUNTO ENTENDIMENTO.xlsx`, aba `VISUALIZ.LATADA TRATOR`:

- Linha 4: uma aplicação por setor/dia ocupado, independentemente do número de produtos.
- H30: capacidade inicial de 8 hectares por trator por dia, ajustável no sistema.
- J30:P30: hectares de cada setor contados uma vez por dia; Sucess e Ceratrap excluídos da área que exige trator.
- Necessidade calculada = hectares elegíveis / capacidade. A tela mostra esse equivalente e a quantidade inteira arredondada para cima. Trata-se de estimativa de necessidade, não de reserva de máquinas.
- DDP: dias entre a poda e a data atual, conforme a fórmula da planilha.
- Área ausente ou divergente entre itens do mesmo setor/dia exige conferência, sem estimativa numérica de tratores.

P.O, monitoria e observações podem ser anotados por parcela/período/semana. O sistema não inventa o porta-enxerto quando não informado. As gravações exigem permissão de edição de aplicações, usam versão para impedir sobrescrita concorrente e registram auditoria. As duas novas tabelas são criadas de modo aditivo, sem alterar programações existentes.

## Validação

Foram executados os testes de seleção, visão semanal, preferências e perfis (21 testes), além de um teste em Chromium cobrindo arrastar, subtotal, edição, gravação, Realização, capacidade, anotações, modo escuro e cabeçalho estreito.

Os testes usam dependências de desenvolvimento `jsdom`, `@electric-sql/pglite`, `playwright` e `@sparticuz/chromium`; elas não são necessárias no servidor de produção.

```sh
node --test tests/sheet-selection.test.mjs tests/mechanical-overview.test.mjs tests/sidebar-appearance.test.mjs tests/experience.integration.mjs tests/profiles.integration.mjs
node tests/layout.browser.mjs
```

A exportação é produzida no servidor a partir das mesmas programações e filtros da tela, com permissão de consulta. `tests/mechanical-export.test.mjs` confere valores, filtros, formatação e acesso.
