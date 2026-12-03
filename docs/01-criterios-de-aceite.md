# OpenDashboard: Critérios de aceite

Gerenciador de tarefas (estilo Jira/ClickUp) com visual simples e limpo.

## 1. Autenticação
- [ ] O único jeito de entrar é com uma conta Google. Qualquer conta Google pode se cadastrar.
- [ ] Quem acessa sem estar logado é mandado para a tela de login.
- [ ] No primeiro login, o usuário é criado com nome, e-mail e foto da conta Google.
- [ ] A sessão continua ativa depois de recarregar a página. Logout encerra a sessão.

## 2. Equipes e convites
- [ ] Qualquer usuário pode criar uma equipe e vira dono (OWNER) dela.
- [ ] Dono e admins convidam pessoas por e-mail. O convite chega por e-mail e expira em 7 dias.
- [ ] Um convidado que ainda não tem conta aceita o convite depois de entrar com o Google, usando o mesmo e-mail do convite.
- [ ] Papéis: OWNER, ADMIN e MEMBER. Só OWNER e ADMIN gerenciam membros.
- [ ] O usuário só vê equipes, quadros e tarefas das equipes de que participa.
- [ ] Um usuário pode participar de várias equipes e alternar entre elas.

## 3. Quadros e status
- [ ] Uma equipe pode ter vários quadros.
- [ ] Todo quadro novo nasce com os status **A fazer**, **Em andamento** e **Concluído**.
- [ ] Cada quadro pode criar, renomear, reordenar e remover os seus status.
- [ ] Um status só pode ser removido depois que suas tarefas forem movidas para outro status.

## 4. Visualização em quadro (kanban)
- [ ] Cada status é uma coluna, e cada tarefa é um card na coluna do seu status.
- [ ] Arrastar um card para outra coluna muda o status, e a mudança persiste depois de recarregar.
- [ ] Dá para reordenar os cards dentro da mesma coluna.
- [ ] O card mostra título, prioridade, responsável (avatar), prazo, etiquetas e o número de subtarefas e comentários.

## 5. Visualização em lista
- [ ] Mostra as mesmas tarefas do quadro em formato de tabela.
- [ ] Dá para ordenar e filtrar por status, responsável, prioridade, etiqueta e prazo.
- [ ] Alternar entre quadro e lista mantém os filtros (que ficam guardados na URL).

## 6. Tarefa
- [ ] Campos:
  - título (obrigatório)
  - descrição (markdown)
  - status
  - prioridade (Baixa / Média / Alta / Urgente)
  - responsável
  - prazo
  - etiquetas
  - criador (preenchido automaticamente)
  - data de criação e de atualização
- [ ] Subtarefas: uma tarefa pode ter tarefas filhas (um nível só), com progresso visível na tarefa pai.
- [ ] Comentários: qualquer membro da equipe comenta. O autor pode editar e apagar os próprios comentários.
- [ ] Anexos: upload de arquivos com até 25 MB cada. É possível baixar e remover.
- [ ] Dá para criar, editar e excluir tarefas.
- [ ] Histórico: toda alteração é registrada (quem mudou, quando, campo, valor antes e depois) e aparece na tarefa.

## 7. Hooks de notificação
- [ ] Os hooks são configurados no próprio formulário de criação da tarefa.
- [ ] Depois de criada a tarefa, só o criador dela edita ou remove os hooks.
- [ ] Gatilhos disponíveis:
  - a tarefa foi movida para o status X
  - qualquer mudança na tarefa
- [ ] Canal disponível: e-mail. O modelo já prevê outros canais no futuro.
- [ ] Destinatários: o próprio criador e/ou **membros da mesma equipe**. Não é permitido informar um e-mail fora da equipe.
- [ ] O hook dispara quando **qualquer pessoa** faz uma mudança que bate com o gatilho, inclusive o próprio criador.
- [ ] O e-mail informa a tarefa, o que mudou (antes e depois), quem mudou, quando, e traz um link para a tarefa. O texto vem no idioma do destinatário.
- [ ] Uma falha no envio não bloqueia a alteração da tarefa. O envio é tentado de novo automaticamente.
- [ ] Se um destinatário sai da equipe, ele para de receber os e-mails.

## 8. Tempo real
- [ ] Quando alguém cria, move ou edita uma tarefa, a mudança aparece em poucos segundos para quem está com o mesmo quadro aberto, sem recarregar a página.

## 9. Internacionalização
- [ ] A interface está disponível em pt-BR e en. O idioma padrão segue o navegador, e o usuário pode trocar nas preferências.
- [ ] Os e-mails (convites e hooks) seguem o idioma do destinatário.

## 10. Segurança
- [ ] Um usuário nunca acessa dados de uma equipe da qual não é membro. A API responde 404, e cada endpoint tem um teste para isso.
- [ ] Toda requisição que altera dados exige um token CSRF válido.
- [ ] O dev-login não existe em produção, e um teste garante isso.
- [ ] Anexos só são baixados por um endpoint que confere a permissão. Nunca por URL pública.
- [ ] Convites têm limite de envio: no máximo 50 por equipe por dia.
- [ ] Nenhum segredo fica versionado (`.env` está no `.gitignore`).

## 11. Edição simultânea
- [ ] Se duas pessoas editam a mesma tarefa, quem salvar com uma versão desatualizada recebe um aviso de conflito e pode recarregar. Nada é sobrescrito sem aviso.

## 12. Não funcionais
- [ ] Visual limpo e consistente: um único design system, com tema claro (o escuro é opcional).
- [ ] Desktop é a prioridade. Em mobile, o layout pode ser simplificado, mas não pode quebrar.
- [ ] A infra local (Postgres e Mailpit) sobe com `docker compose up -d`.
- [ ] Erros da API seguem o formato ProblemDetail (RFC 9457), e o front mostra mensagens traduzidas.
- [ ] A CI roda, a cada push:
  - os testes do backend, incluindo arquitetura e módulos;
  - lint, testes e build do front;
  - a checagem de que os tipos estão em dia com o contrato;
  - os testes E2E.
