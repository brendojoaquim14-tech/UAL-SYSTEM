# Métricas e programações fitossanitárias

O cadastro de Métricas é uma planilha contínua de modelos reutilizáveis. Mantém a ordem dos itens e apresenta SEM, DAP, PARCELA, SAP, Data, Código, Produtos, Grupo, Classe, Alvo, Unidade, Calda, Dose/ha, Dose/100L, Forma, Dose final/ha, R$/ha, Situação e Observações. O preço unitário permanece editável no final para conferir custos. O importador preserva SEM/SAP/Data quando essas colunas existem no XLSX. Datas não disponíveis na referência permanecem em branco. DAP negativo é anterior à poda.

Fitossanitário abre uma lista completa de programações do período selecionado, pesquisável por código, parcela, ciclo e nome da métrica, com filtros por período (padrão 2027.1), área e data de poda dependente da área. Os controles têm a mesma altura; não há paginação nem botão de aplicações anteriores. Nova programação exige ano, parcela, ciclo (ano informado ou seguinte), métrica ativa, responsável e data de referência. Cada linha possui a opção Usar. A seleção e o cadastro são validados no servidor; é necessário selecionar ao menos um item.

Ao salvar, `schedules.snapshot` conserva a identificação da métrica e sua versão, área e hectares, data de referência, responsável e todos os itens com a seleção utilizada. Apenas os itens selecionados geram aplicações, inicialmente Realizado. Itens não usados são preservados na consulta e exportação, sem entrar na previsão de estoque. Datas e cálculos são derivados no servidor a partir da métrica persistida, nunca do conteúdo livre enviado pelo navegador.

A cópia original `schedules.snapshot` permanece estável. A execução em `apps.schedule` permite ajustar calda, dose/ha, dose/100L e preço, sem alterar métrica, catálogo ou outras aplicações. O servidor recalcula a dose final, consumo da área e custos pelo cálculo compartilhado: dose/ha positiva tem prioridade; caso contrário, dose/100L × calda ÷ 100. Consumo = dose final × hectares, com conversão de ml para L e g para kg. Custos usam o preço por L/kg/un, sem arredondar antes da multiplicação. A tela e a exportação usam os valores atuais da execução. Datas, produtos, área e seleção continuam preservados.

Os endpoints de dose e realização exigem a aplicação pertencente à programação, versão atual e perfil autorizado, revalidado na transação. São auditados. Consumos ativos precisam de estorno antes de alteração. A edição genérica continua bloqueando mudanças nos campos fixos.

Consultas exigem `apps.view`. Escrita exige `apps.write`; criação e opções de criação exigem adicionalmente `areas.view`, `products.view` e `metrics.view`. O servidor revalida o perfil na transação. Alterações de realização são auditadas.

A migração 8 agrupa aplicações anteriormente geradas por métrica/área/ciclo, mantendo seus dados, versões, doses e realização originais. Aplicações manuais e movimentos de estoque existentes são preservados no banco. O endpoint antigo `metric-generate` utiliza o mesmo fluxo de criação de programação para compatibilidade, considerando todos os itens quando não há seleção explícita.

Verificações: `node --test tests/*.mjs`; interface com `CHROME_BIN=/caminho/do/chrome node verify-schedules-browser.mjs` (requer Playwright). O teste de interface usa banco descartável PGlite e verifica planilha compacta, criação, exclusão de item da seleção, persistência, idiomas, tema escuro e cabeçalho móvel.
