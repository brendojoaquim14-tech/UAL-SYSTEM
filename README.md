# Portal UAL

Portal fitossanitário da Uruás Agrícola, preparado para Node.js 24 e PostgreSQL no Railway.

## Conteúdo

- Campo → Cadastro → Produtos e Áreas.
- Campo → Produção → Fitossanitário.
- Cadastro de usuários com perfis Administrador, Operador e Consulta.
- Senha mínima de 8 caracteres e troca de senha.
- Histórico de alterações com valores anteriores e novos.
- Exportação XLSX, colunas ajustadas ao texto, Editar à direita e rolagem horizontal superior.
- Carga inicial de 516 produtos da planilha e 36 áreas, com calendário de poda 2027.1 e a correção confirmada da válvula 1/B para 30/11/2026.

Esta é uma instalação nova. A carga inicial vem dos arquivos fornecidos durante o desenvolvimento. Contas, senhas, aplicações, logs e alterações posteriores feitas na versão hospedada do Sites precisam de uma migração separada se forem necessárias no Railway.

## Subir no GitHub

1. Extraia o ZIP.
2. Crie um repositório privado para o UAL, pois o arquivo data/seed.json contém dados agrícolas e comerciais da empresa.
3. Envie o conteúdo desta pasta para a raiz do repositório, incluindo Dockerfile, railway.json, package.json, package-lock.json e as pastas src, public e data.
4. Inclua também .gitignore e .dockerignore. Use .env.example apenas como referência.

## Implantar no Railway

1. Crie um projeto e adicione um serviço PostgreSQL.
2. Adicione um serviço a partir do repositório GitHub do UAL.
3. Nas variáveis do serviço UAL, configure DATABASE_URL usando uma referência à variável DATABASE_URL do serviço PostgreSQL.
4. Configure ADMIN_USER com o login inicial e ADMIN_PASSWORD com uma senha de pelo menos 8 caracteres.
5. Faça o deploy. O Dockerfile instala as dependências e inicia o servidor. O processo cria as tabelas, carrega os dados iniciais e cadastra o administrador em uma transação.
6. Em Settings → Networking do serviço UAL, gere um domínio público.
7. Abra o domínio e entre com ADMIN_USER e ADMIN_PASSWORD. Cadastre a equipe em Usuários e permissões → Usuários.

Exemplo da referência quando o serviço do banco se chama Postgres:

```text
DATABASE_URL=${{Postgres.DATABASE_URL}}
ADMIN_USER=admin
ADMIN_PASSWORD=defina_sua_senha_no_Railway
```

O Railway fornece PORT automaticamente. O servidor escuta em 0.0.0.0 e usa essa porta. NODE_ENV=production já está no Dockerfile. O endpoint /health consulta o PostgreSQL para verificar a disponibilidade.

PUBLIC_URL é opcional. Se configurada, use a origem completa do domínio do UAL, como https://ual.exemplo.com. Atualize essa variável quando trocar o domínio.

ADMIN_USER e ADMIN_PASSWORD só criam a primeira conta quando a tabela de usuários está vazia. Depois da criação, a senha é administrada pelo portal. Alterar essas variáveis não redefine uma conta existente. Você pode remover ADMIN_PASSWORD das variáveis depois do primeiro deploy.

A conexão entre serviços usa a rede privada do Railway. Para conectar a um PostgreSQL externo que exige TLS, configure DATABASE_URL conforme o provedor, incluindo sslmode e o certificado necessário.

## Executar localmente

Instale Node.js 24 e tenha uma instância PostgreSQL disponível.

1. Copie .env.example para .env.
2. Preencha DATABASE_URL, ADMIN_USER e ADMIN_PASSWORD.
3. Execute:

```sh
npm ci
npm start
```

Abra http://localhost:3000.

## Persistência e atualizações

Todos os registros e sessões ficam no PostgreSQL. As imagens e a interface são entregues pela aplicação. Não é necessário volume no serviço UAL.

A carga inicial é executada uma única vez, registrada na tabela migrations. Reiniciar ou fazer novo deploy preserva os registros existentes. Editar data/seed.json depois da primeira carga não modifica o banco em uso.

Os códigos de produtos são atribuídos em transação, de 0001 até 1000. Atualizações simultâneas do mesmo registro são verificadas pela versão do registro. Alterações dos cadastros geram auditoria no banco.

## Perfis de acesso

Em **Usuários e permissões → Perfis de acesso**, crie um perfil, escolha seus acessos por módulo e salve. Em **Usuários**, selecione o perfil para cada pessoa. A tela permite buscar, editar, ativar e inativar perfis; a exclusão exige que não existam usuários vinculados.

- Administrador: perfil protegido com acesso completo.
- Operador: mantém visualização e edição de áreas, produtos e aplicações.
- Consulta: mantém visualização e exportação dos cadastros.
- Perfis adicionais: permissões configuráveis para Dashboard, Campo/Cadastro, Campo/Produção, Usuários, Perfis e Log de alterações.

Editar um cadastro exige a permissão de visualizá-lo. Aplicações exigem visualização de áreas e produtos para identificar seus vínculos. Gestores delegados só podem atribuir permissões que eles próprios possuem; apenas Administradores podem atribuir o perfil Administrador.

As permissões são verificadas no servidor em cada requisição. Inativar um perfil bloqueia o login e o uso das sessões existentes. Alterar permissões tem efeito nas próximas requisições; a navegação atualiza os menus. As operações de usuários e perfis são auditadas e verificam a versão para evitar sobrescritas concorrentes. O perfil Administrador é protegido e o usuário não pode trocar seu próprio perfil.

A migração 3 preserva as contas e as senhas existentes, vinculando cada usuário ao perfil correspondente ao seu papel anterior. Reiniciar o serviço não recria nem sobrescreve os perfis.

A tela inicial exibe apenas os três cartões de totais. O submenu selecionado (Cadastro ou Produção) recebe destaque próprio na lateral.

### Validação de perfis

Os testes de integração usam PostgreSQL embarcado (PGlite), sem acessar o banco de produção:

```sh
npm install --no-save --package-lock=false @electric-sql/pglite
node --test tests/profiles.integration.mjs
node --test tests/cycles.test.mjs
```

## Arquivos principais

- src/server.mjs inicia o servidor HTTP e a conexão PostgreSQL.
- src/database.mjs executa transações, carga inicial e alocação de códigos.
- src/schema.sql contém o esquema e os gatilhos de auditoria.
- src/api.mjs implementa autenticação e operações dos cadastros.
- public/index.html contém a interface, estilos e exportação XLSX.
- data/seed.json contém os dados da primeira instalação.

## Documentação da plataforma

O Railway permite implantar a aplicação pelo repositório GitHub com Dockerfile e conectar o banco por variável de referência. Consulte a documentação oficial de [implantação com Dockerfile](https://railway.com/guides/docker-compose) e de [PostgreSQL](https://docs.railway.com/databases/postgresql).

## Verificação

Consulte VERIFICACAO.txt para o resultado dos testes realizados neste pacote. A implantação na sua conta Railway deve ser conferida pelo resultado do deploy e pelo endpoint /health.
