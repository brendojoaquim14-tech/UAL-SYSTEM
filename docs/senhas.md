# Senhas e identificação de usuários

O nome do usuário é preservado na exibição. Login e índice de unicidade usam lower(name), aceitando Brendo/brendo/BRENDO como a mesma conta e impedindo cadastros que diferem apenas em caixa. A senha continua sensível a maiúsculas e minúsculas.

A opção Exigir troca de senha no próximo acesso está no cadastro e na edição. Novos usuários e redefinições administrativas recebem uma senha temporária, com a exigência opcional. A migração 9 mantém usuários existentes sem exigência até o administrador marcá-la.

Uma conta com must_change_password=true pode consultar a sessão, sair e trocar a própria senha; todos os módulos e APIs de negócio ficam bloqueados, inclusive para administradores. A tela pede senha atual, nova senha diferente e confirmação. O servidor valida a senha e a confirmação, atualiza hash/salt e remove a exigência na mesma transação, revogando outras sessões. A flag não é aceita do usuário no endpoint de troca. Não há senhas em texto claro ou hashes no log de auditoria.

A edição administrativa permite senha temporária opcional. Se vazia, preserva a senha existente. Redefinições exigem users.manage, validação de concessão de perfil, versão atual e revogam as sessões do usuário. Login e troca bloqueiam a linha do usuário enquanto verificam as credenciais para impedir corrida com redefinições. A API revalida a exigência em cada requisição.

Validação: tests/password.integration.mjs e verify-password-browser.mjs (Playwright, CHROME_BIN opcional).

O campo Nome (display_name, até 150 caracteres) é separado do Usuário de login. Aparece na listagem de usuários e no rodapé compacto do menu, com iniciais, perfil e botão de sair. A migração 11 preenche contas existentes com o login até que o administrador informe o nome desejado. Edições validam permissão e versão e registram a alteração na auditoria; não mudam o login, as credenciais ou a autoria histórica.
