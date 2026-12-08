# Métricas e programações fitossanitárias

O cadastro de Métricas é uma planilha contínua de modelos reutilizáveis. Mantém a ordem dos itens e apresenta SEM, DAP, PARCELA, SAP, Data, Código, Produtos, Grupo, Classe, Alvo, Unidade, Calda, Dose/ha, Dose/100L, Forma, Dose final/ha, R$/ha, Situação e Observações. O preço unitário permanece editável no final para conferir custos. O importador preserva SEM/SAP/Data quando essas colunas existem no XLSX. Datas não disponíveis na referência permanecem em branco. DAP negativo é anterior à poda.

Fitossanitário abre uma lista paginada de programações, pesquisável por código, parcela, ciclo e nome da métrica, com filtro por ano de trabalho. Nova programação exige ano, parcela, ciclo (ano informado ou seguinte), métrica ativa, responsável e data de referência. Cada linha possui a opção Usar. A seleção e o cadastro são validados no servidor; é necessário selecionar ao menos um item.

Ao salvar, `schedules.snapshot` conserva a identificação da métrica e sua versão, área e hectares, data de referência, responsável e todos os itens com a seleção utilizada. Apenas os itens selecionados geram aplicações, inicialmente Realizado. Itens não usados são preservados na consulta e exportação, sem entrar na previsão de estoque. Datas e cálculos são derivados no servidor a partir da métrica persistida, nunca do conteúdo livre enviado pelo navegador.

Não há edição nem exclusão de programação salva. O endpoint de acompanhamento aceita apenas a realização de uma aplicação pertencente à programação, com versão para impedir sobrescrita concorrente. A rota anterior de edição de aplicações também bloqueia alterações dos seis campos fixos quando a aplicação tem programação. Consumos ativos devem ser estornados antes de alterar a realização.

Consultas exigem `apps.view`. Escrita exige `apps.write`; criação e opções de criação exigem adicionalmente `areas.view`, `products.view` e `metrics.view`. O servidor revalida o perfil na transação. Alterações de realização são auditadas.

A migração 8 agrupa aplicações anteriormente geradas por métrica/área/ciclo, mantendo seus dados, versões, doses e realização originais. Aplicações manuais permanecem em Aplicações anteriores e estoque. O endpoint antigo `metric-generate` utiliza o mesmo fluxo de criação de programação para compatibilidade, considerando todos os itens quando não há seleção explícita.

Verificações: `node --test tests/*.mjs`; interface com `CHROME_BIN=/caminho/do/chrome node verify-schedules-browser.mjs` (requer Playwright). O teste de interface usa banco descartável PGlite e verifica planilha compacta, criação, exclusão de item da seleção, persistência, idiomas, tema escuro e cabeçalho móvel.
