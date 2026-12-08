# Conferência do Excel original — 08/12/2026

Fonte: `NATAN JUNTO ENTENDIMENTO.xlsx`, fornecido pelo usuário. Revisão de fórmulas e resultados armazenados, sem alterar ou recalcular o arquivo original no Excel.

## Campos de entrada e resultados

| Fluxo | Entradas identificadas | Preenchimento automático confirmado |
| --- | --- | --- |
| Cadastro CADPROD | Produto, código original, unidade, doses, volume, preço, grupo, classe e alvo | O7 = E7 + F7 × I7 / 100; P7 = O7 / 1000 × N7 |
| Matriz L7-AB I_2027 | Poda M3; parcela F4; espaçamentos M4/N4 e plantas F7; DAP B10; código F10; calda L10; forma O10; situação R10; observação S10 | G:N buscam produto, grupo, classe, alvo, unidade e doses no CADPROD, exceto a calda digitada; E10 = M3 + B10; A10 = WEEKNUM(E10); P10 = M10 + L10 / 100 × N10; Q10 busca preço no cadastro e multiplica P10 / 1000. SAP D10 está como valor fixo nessa linha. |
| Ordem diária, aba PUXA DO GERAL - =;VAICAMPO | Data C3; operações Q7; bicos S7; trator, implemento, pressão, tipo de bico, operador, marcha, barra e execução | A7:L21 busca aplicações da data; M7 calcula quantidade; N7 calcula calda. |
| NECCOMPRXESTOQUE | Semanas marcadas SIM em B5:B110 | G5 soma a necessidade das semanas; H5 busca estoque final; I5 = MAX(0; G5 − H5); J5 compara saldo e necessidade; K5 reúne matrizes. |
| Estoque | Contagem inicial e data de corte; entradas; execução no Histórico | H5 = E5 + F5 − G5. Entradas e Histórico posteriores ao corte alimentam F e G. |

## Ordem diária

- Base: dose final por hectare × hectares ÷ número de operações (mínimo 1).
- Herbicida: usa a base, independentemente do número de bicos.
- Mãozinha com produto Gibb: usa a base, independentemente dos bicos.
- Demais casos com número de bicos: base × bicos / 20.
- Mãozinha sem Gibb e sem bicos: a fórmula original exige informar bicos. O sistema mostra pendência em vez de inventar quantidade.
- Calda por operação: volume L/ha × hectares ÷ operações. A calda se repete nos produtos da mesma mistura e não deve ser somada como se fossem preparos independentes.

Conferência independente: 443 doses calculáveis da matriz L7-AB coincidem com os resultados armazenados; 15 quantidades e volumes da ordem diária coincidem (tolerância de 0,000001). As 15 linhas de regressão estão em `tests/fixtures/mechanical-excel.json`, com identificação das células e SHA-256 da fonte.

## Pontos identificados e decisões

- Preços não estavam todos vazios: Ethrel tem R$ 444,325/ha em Q10, Redusor R$ 10,575/ha em Q11 e Actara R$ 178,82/ha em Q13. Não se pode interpretar preço ausente no sistema como custo zero.
- A métrica inicial do sistema omitia `unitPrice`; parte do cadastro guardava o preço original somente nas observações. Novas programações agora copiam o preço disponível do cadastro, inclusive essa evidência legada, quando o item não tem preço definido. Campo explicitamente apagado permanece em branco. Registros antigos salvos não recebem preços por migração.
- A dose final soma as duas bases, como P10. Antes o sistema dava preferência à dose/ha quando ambas estavam preenchidas. Datas continuam poda + DAP.
- NECCOMPRXESTOQUE e a matriz usam WEEKNUM padrão, domingo a sábado; BASE_APLIC usa WEEKNUM com início na segunda-feira. O sistema padroniza SEM e filtros de compras/listagem pelo padrão da matriz/Compras, incluindo o ano na escolha das semanas de compra.
- O estoque do sistema mantém movimentos auditáveis e baixa explícita, enquanto o Excel soma o Histórico. Aplicação não realizada continua sendo necessidade; aplicação já baixada sai da necessidade para evitar desconto duplicado.
- O plano de compras soma semanas selecionadas e desconta o saldo uma vez por família de produto. Não utiliza pedidos de compra em aberto nem inventa saldo para estoque sem unidade definida.
- O arquivo tem matrizes mais extensas do que a métrica anteriormente transcrita das imagens. Esta alteração não importa todas essas linhas nem substitui cadastros, contagens ou históricos com dados do arquivo.
- Regra de trator confirmada pelo usuário em 08/12/2026: coluna Forma com Mãozinha, Ethrel, Pro Gibb e Extras. Garrafa PET e fertirrigação são excluídas. A consulta identifica automaticamente essas formas em programações existentes e futuras, sem alterar os registros. O lembrete foi cancelado.

## Interfaces

Campo → Produção → Pulverização mecânica: calendário semanal, ordem diária, quantidades programadas e por operação, configuração persistente do equipamento e execução vinculada à aplicação original.

Estoque → Necessidade × Estoque: escolha de semanas, período da programação, busca, quantidade necessária, saldo, projeção, falta, matrizes e subtotal por unidade. Contagem e movimentos continuam acessíveis em uma aba interna.

Perfis espelham a árvore do menu, sem conceder permissões novas aos usuários. Pulverização compartilha os acessos existentes de aplicações; isso é indicado no editor. Alterar um acesso compartilhado atualiza todas as suas representações.
