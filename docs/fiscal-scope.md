# Central fiscal UAL — estado em 10/12/2026

Objetivo: centralizar documentos recebidos e emitidos, cadastros, estoque, impressão e emissão de NF-e de produtos e NFS-e de serviços. Qive é o capturador atual; Agro Ideias é o emissor do XML de referência.

## Entrega implementada

- Cadastro fiscal: clientes, fornecedores e produtos. A chave de produto importado combina documento do emitente e código original; códigos de fornecedores diferentes não se misturam. Correções manuais não são sobrescritas pela reimportação.
- Central NF-e modelo 55: recebidas, emitidas e rascunhos; pesquisa, datas, seleção, subtotal, paginação e download do XML original. Recebidas existentes são preservadas e aparecem na central.
- Importação de XML autorizado com protocolo, identificação do papel da UAL, validação do documento e prevenção de duplicidade pela chave. Serviços NFS-e não são tratados como NF-e.
- Tradução do produto fiscal para o produto interno. A entrada passa pela conferência existente, incluindo conversão da unidade e parcelas. Confirmar é que movimenta o estoque; importar ou consultar não movimenta. Repetições não criam outra entrada.
- Entrada manual positiva em Estoque → Estoque atual e movimentos, com motivo, usuário e identificador para impedir duplicação na repetição da solicitação. Não substitui a contagem física.
- A1: upload na tela autenticada, conferência local de senha, chave, CNPJ e validade, armazenamento adicional com AES-256-GCM e chave derivada da senha. A senha não é armazenada nem auditada. Nenhum A1 real integra o código, os testes ou os arquivos públicos.
- Conector de distribuição NF-e no Ambiente Nacional: consulta manual com A1, NSU persistente, reserva de consulta e intervalo de uma hora quando necessário. Documentos e eventos são arquivados antes de avançar o cursor. Falhas preservam o cursor; cancelamento bloqueia nova entrada e não estorna automaticamente movimentos históricos.
- Rascunho NF-e: cliente, produtos próprios, natureza, CFOP, quantidade, preço e informações adicionais. Valores calculados com aritmética decimal inteira. XML próprio importado pode servir de referência para o rascunho, sem alterar o original.
- Numeração proposta: início 1000 autorizado pelo usuário; série 1 baseada no exemplo e apresentada para conferência. Salvar o rascunho não reserva nem consome numeração.
- Permissões organizadas na mesma disposição do menu. Novas permissões fiscais não são concedidas automaticamente aos perfis operacionais existentes.

## Pendências explícitas

**Ainda não há transmissão fiscal, emissão em homologação/produção, manifestação do destinatário, impressão DANFE oficial ou integração NFS-e.** A interface chama a preparação de rascunho e não oferece transmissão fictícia.

O certificado real foi enviado pelo usuário, mas permanece sem validação enquanto sua senha não for fornecida na tela protegida. Os testes usam certificados sintéticos; nenhuma chamada fiscal real nem emissão foi feita nesta entrega.

Antes de substituir Qive: coordenar o uso do NSU com o capturador atual, importar o acervo e conferir cobertura. A distribuição não deve ser apresentada como recuperação de todo o histórico nem como busca garantida das próprias NF-e. Resumos podem exigir manifestação antes da obtenção do XML completo; essa ação precisa de fluxo próprio explícito.

Para NF-e: implementar geração, assinatura, validação XSD vigente, homologação, autorização e consulta/recuperação após falha; guardar protocolo e rejeições; confirmar série, sequência e regras tributárias com o responsável. O exemplo é remessa para industrialização (CFOP 5901), não uma regra universal de venda. Impostos e textos legais não devem ser copiados indiscriminadamente.

Para NFS-e: confirmar portal/provedor utilizado em Petrolina, inscrição municipal, credenciamento e exemplo de serviço; implementar captura/emissão no conector adequado, sem movimentação física de estoque.

## Validação

Testes de integração em PostgreSQL/PGlite cobrem importação, catálogos, duplicidade, estoque, cancelamento, permissões, concorrência por versão, reserva de consulta, criptografia, certificado sintético e totais. Testes DOM cobrem as telas, seleção, cadastros sem vínculo de estoque, configuração e salvamento de rascunhos. Não substituem validação visual no navegador nem homologação fiscal.

Execução local de testes: instalar dependências de desenvolvimento temporárias `@electric-sql/pglite` e `jsdom` e executar os arquivos `tests/fiscal.integration.mjs`, `tests/fiscal.ui.test.mjs`, `tests/stock.integration.mjs`, `tests/operations.integration.mjs`, `tests/profiles.test.mjs` e `tests/profiles.integration.mjs` com `node --test`.
