# Notas, métricas, estoque e necessidade semanal

## Fluxo de uso

1. Em **Estoque → Saldos e contagens**, registrar a quantidade física atual de cada produto e sua unidade. O sistema grava a diferença como ajuste e conserva o histórico. Uma contagem posterior substitui o saldo corrente pela quantidade física informada, sem apagar entradas anteriores.
2. Em **Financeiro → Notas de entrada**, importar o XML completo da NF-e. O destinatário inicial aceito é `32.565.444/0001-60`; administradores podem configurar outros documentos. A chave impede importação duplicada e os bytes originais permanecem disponíveis para download.
3. Traduzir cada item para um produto UAL existente ou cadastrar um novo produto em análise. Conferir a conversão: quantidade do XML × fator = quantidade na unidade de estoque. Exemplo: 2 CX × 12 L/CX = 24 L. A tradução é lembrada por fornecedor e código; se a unidade de compra mudar, o fator precisa ser conferido novamente.
4. Conferir as parcelas vindas do XML ou informar vencimentos e valores manualmente. Uma diferença entre a soma das parcelas e o total da nota exige justificativa. **Confirmar e dar entrada** grava, na mesma transação, confirmação, vínculos, entradas de estoque e contas a pagar. Se a mercadoria já estiver incluída na contagem física, marcar a opção correspondente e justificar: a nota gerará os pagamentos sem duplicar o saldo. Essa opção exige contagem já registrada. Não há comunicação com SEFAZ ou bancos, nem alteração do XML.
5. Em **Financeiro → Contas a pagar**, registrar a baixa manual com data e observação. Estornos exigem motivo e ficam no histórico.
6. Em **Campo → Cadastro → Métricas**, importar o XLSX original. O sistema procura cabeçalhos de parcela, DAP/DT e produto; escolhe a combinação aba/parcela com mais linhas válidas, sem juntar áreas, e apresenta a comparação. Linhas vazias, sem DAP válido ou com erros como `#N/D` são excluídas. Fórmulas precisam ter resultados salvos pelo Excel. Produtos não identificados com nome exato devem ser vinculados manualmente. Nenhuma dose é deduzida da descrição comercial.
7. A referência padrão é a **poda**: DAP -14 significa quatorze dias antes da poda, DAP 0 o dia da poda. A coluna **Dose** representa a dose final por hectare, na unidade informada; revisar essa coluna e as condições de aplicação antes de salvar. Os demais campos preservam o contexto da planilha.
8. Em **Campo → Produção → Fitossanitário**, selecionar métrica, área, ciclo e responsável, conferir a prévia e gerar. A situação inicial é **Realizado**, editável para **Não realizado**. Cada aplicação mantém uma cópia da métrica, da dose, dos hectares e da data de referência. Mudanças posteriores no modelo ou no tamanho da área não reescrevem a aplicação gerada. Repetir a mesma métrica/área/ciclo é bloqueado.
9. Gerar aplicações não movimenta estoque. **Baixar consumo** exige conferir a execução, uma data não futura e saldo suficiente. A dose final por hectare × hectares é convertida entre ml/L ou g/kg; conversões entre massa e volume não são presumidas. É necessário estornar a baixa antes de editar uma aplicação já baixada.
10. Em **Estoque → Necessidade semanal**, analisar de 1 a 52 semanas a partir da semana atual. A previsão considera aplicações não baixadas, exceto as marcadas **Não realizado**. Saldo projetado = saldo anterior − necessidade. “Comprar na semana” é a falta adicional naquela semana; faltas anteriores continuam aparecendo no saldo projetado negativo. A tela identifica saldos sem contagem e aplicações sem dose/unidade utilizável e permite exportar XLSX.

## Histórico e permissões

- Perfis existentes não recebem automaticamente os novos acessos. O Administrador conserva acesso completo; conceder as permissões dos novos módulos na tela Perfis de acesso.
- Notas, parcelas, tradução, gerações e alterações administrativas têm auditoria. Estoque possui movimentos imutáveis, inclusive ajustes, entradas, consumos e estornos.
- Transações, versões e bloqueios de linha protegem confirmações e contagens concorrentes. Não há exclusão do histórico nem execução de pagamentos bancários.
- Os XMLs têm limite de 2 MB; XLSX, 5 MB comprimidos e 40 MB declarados descomprimidos. DTD e entidades externas são rejeitados. A importação verifica a estrutura básica, destinatário, chave e protocolo informados no XML; não verifica assinatura digital nem situação fiscal atual online.
- O cadastro inicial mantém produtos e áreas. A migração 5 organiza o mesmo produto e composição em produto principal e doses numeradas (ex.: Disperse 0001, doses 0001.1 a 0001.4), preservando IDs e vínculos históricos. Estoque, tradução de XML e necessidade semanal somam as doses pelo produto principal, com conversões ml/L e g/kg. Saldos com unidades incompatíveis pedem conferência. Múltiplas contagens anteriores tornam a contagem consolidada pendente.
- A migração 6 inclui uma referência inativa de 170 itens da imagem L7-AB (anexo 05), sem linhas com erros de planilha. Os 44 itens com DAP em branco permanecem sem data e impedem a ativação até a conferência. Haddack 1000 ml/ha e HERA 30 ml/100L entram como cadastros em análise, conforme os valores da imagem. A métrica preserva condições e doses; não gera aplicações nem movimenta estoque automaticamente. O original XLSX continua podendo substituir o rascunho.
- A importação de métricas distingue doses por código original, produto e valores da dose; nomes repetidos deixam de escolher uma dose arbitrária. Selecionar uma dose preenche seus valores na métrica.
- A navegação destaca o módulo imediatamente e reutiliza consultas em memória por 60 segundos (sessão por 30 segundos), descartadas após qualquer gravação. A API mantém a validação de permissões e versão em todas as operações; respostas atrasadas não substituem um módulo novo.

## Ajuda, idioma e aparência

- O cabeçalho possui Ajuda/FAQ, seletor PT-BR/EN/ES e Modo escuro. A faixa superior usa transição gradual entre verde, branco e vermelho.
- Ajuda abre as orientações da tela atual. A Central de Ajuda pesquisa por título, conteúdo e módulo no idioma selecionado. O servidor aplica as permissões antes de listar módulos ou pesquisar; acesso direto a um artigo não autorizado também é bloqueado. Conteúdos de edição exigem a permissão de editar. A ajuda não usa o cache de consultas do navegador, para refletir revogações imediatamente.
- Idioma e tema são gravados em `users.preferences`, apenas para a conta autenticada. Valores são validados no servidor; alterações parciais preservam a outra preferência. Novos usuários começam em português e tema claro. A migração adiciona a coluna com valor padrão sem alterar os cadastros existentes.
- Menus, títulos, campos, botões, mensagens e ajuda possuem traduções em português, inglês e espanhol. Nomes, códigos, XMLs, observações e demais valores cadastrados são preservados. Trocar idioma não recria o formulário nem descarta campos em edição.
- O tema escuro cobre tabelas, formulários e janelas. A impressão força fundo claro; o estilo dos arquivos XLSX independe do tema. Os controles têm nomes acessíveis, foco visível e operação por teclado. Escape fecha a ajuda e devolve o foco ao botão de abertura.

## Validação

Node 24. Dependências de teste opcionais: `npm install --no-save @electric-sql/pglite playwright playwright-core`.

```sh
node --test tests/*.mjs
npx playwright install chromium
node verify-experience-browser.mjs
```

Os testes de integração usam PostgreSQL em memória via PGlite: migrações e reinício, isolamento por perfil, preservação do XML, duplicidade, parcelas, baixas/estornos, importação de métrica, datas negativas de DAP, histórico das aplicações, conversões de embalagem, contagem física, consumo e faltas semanais. Os XMLs e doses usados nos testes são sintéticos.

Os testes de experiência verificam isolamento e persistência das preferências, ajuda por permissão incluindo pesquisa/acesso direto/revogação, navegação em inglês/espanhol, preservação de dados, teclado, telas de 320 e 390 px, impressão clara, estilo XLSX e recuperação após falha ao salvar. `CHROME_BIN` permite informar um Chromium já instalado. As capturas geradas pela verificação são artefatos locais.

