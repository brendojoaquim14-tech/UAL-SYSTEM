# Central fiscal UAL — escopo confirmado em 10/12/2026

Objetivo: substituir o Qive com uma central no Portal UAL para consultar e imprimir documentos recebidos e emitidos, além de emitir NF-e de produtos e NFS-e de serviços.

Empresa informada pelo usuário: UAL-URUAS AGRICOLA LTDA / Frutas Ual, Petrolina/PE. Certificado A1 está sendo providenciado pelo responsável. Ainda é necessário confirmar o portal/provedor atual da NFS-e, inscrição municipal, configurações fiscais e credenciamento de emissão.

## Base existente

Importação de XML autorizado modelo 55, validação do destinatário, prevenção de duplicidade por chave, armazenamento do XML original, vínculos com produtos, entrada de estoque e contas a pagar. Ainda não há busca automática nem emissão fiscal implementadas.

## Próximas entregas

- Central com recebidas/emitidas e tipos NF-e/NFS-e; busca, período, empresa, situação, seleção e totais.
- Importação do acervo exportado do Qive e conciliação para não duplicar documentos nem movimentos.
- Conectores de distribuição conforme o tipo de documento, guardando cursores, eventos e XML originais. Não assumir que a consulta DF-e de destinatário recupera as NF-e próprias nem todo o histórico; usar o acervo do emissor e importação para completar a cobertura.
- Emissão de produtos e serviços em fluxos separados; rascunhos, validação, homologação, transmissão explícita, protocolos e rejeições. Definir regras tributárias com os dados da empresa antes de liberar produção.
- Impressão de documentos auxiliares a partir de documentos válidos; permissões e auditoria por ação.

A preferência de visual implementada nesta entrega é independente dessas integrações. Nenhum certificado ou segredo deve ser versionado no repositório.
