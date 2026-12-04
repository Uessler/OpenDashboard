# OpenDashboard: Plano de implementação

Cada fase termina com **algo que funciona de ponta a ponta**: backend, frontend, revisão e E2E.

**Fluxo de cada fase:**
1. O Codex entrega o contrato (controllers e DTOs, que podem ser stubs) e o `openapi.json`.
2. Com o contrato pronto, o Antigravity gera os tipos e constrói a interface. Enquanto isso, o Codex implementa o backend.
3. O Lince revisa cada entrega e escreve os testes E2E da fase.
4. O coordenador confere os critérios de aceite da fase e combina o commit com o usuário.

Legenda: **[C]** Codex (backend) · **[A]** Antigravity (frontend) · **[L]** Lince (QA) · **[M]** coordenador

---

## Fase 0: Fundação

**Objetivo:** os dois projetos sobem, fazem login (dev-login e Google) e mostram "Olá, {nome}".

**[M]**
- Repositório, docs, ADRs, `AGENTS.md`, `docker-compose.yml` e `.env.example`. *Feito.*
- CI (`.github/workflows/ci.yml`), escrita depois que os comandos de build estiverem estáveis.

**[C] Backend**
- Projeto Gradle (Kotlin DSL) com wrapper, Java 25 via toolchain e Spring Boot 4, com as dependências:
  - web, security, oauth2-client, data-jpa, validation, mail, actuator;
  - flyway e postgresql;
  - spring-session-jdbc;
  - spring-modulith (core, jpa e events);
  - springdoc;
  - testcontainers e archunit.
- Pacotes de todos os módulos criados (`package-info.java` com `@ApplicationModule` quando precisar).
- Migration `V1__users_and_sessions.sql`: tabela `users` e as tabelas do Spring Session e do Event Publication Registry.
- Módulo `identity`: `User` no domínio, port `UserRepository` e caso de uso `LoginWithGoogle`, que cria ou atualiza o usuário a partir do `OidcUser`.
- Segurança:
  - `oauth2Login`, sucesso redirecionando para `/`;
  - `/api/**` exige login e responde **401 em JSON** (sem redirect);
  - CSRF no modo SPA;
  - `forward-headers-strategy=framework`;
  - logout em `POST /logout`.
- Dev-login `POST /api/dev/login {email, name}`, só nos perfis `dev` e `test`.
- `GET /api/me` → `{id, email, name, avatarUrl, locale}`.
- Handler global de ProblemDetail.
- Task Gradle `generateOpenApiDocs`, que gera `src/main/resources/openapi.json`.
- Testes:
  - ArchUnit, para o `domain` sem Spring;
  - `ApplicationModules.verify()`;
  - `/api/me` com dev-login, via Testcontainers;
  - `/api/me` sem login responde 401;
  - dev-login ausente no perfil padrão;
  - POST sem CSRF responde 403.

**[A] Frontend**
- Vite, React, TypeScript strict e pnpm. Tailwind v4, shadcn/ui, React Router, TanStack Query, react-i18next (pt-BR e en), openapi-typescript e openapi-fetch, ESLint, Prettier, Vitest e Testing Library.
- Proxy do Vite: `/api`, `/oauth2`, `/login/oauth2` e `/logout` vão para `:8080`, com `xfwd: true`.
- `pnpm gen:api` gera os tipos a partir de `../backend/src/main/resources/openapi.json`.
- Cliente de API:
  - envia o CSRF (`X-XSRF-TOKEN`) em requisições que não são GET;
  - um 401 leva para `/login`;
  - converte ProblemDetail em mensagem traduzida.
- Tela `/login`: botão "Entrar com Google", que leva a `/oauth2/authorization/google`. Em dev, há também um formulário de dev-login.
- Layout autenticado (app shell): barra lateral para as equipes e quadros que vêm depois, e topo com avatar, troca de idioma e logout.
- Página inicial com "Olá, {nome}", usando `GET /api/me`.
- Visual base: tokens de cor, tipografia e espaçamento definidos uma vez, em tema claro.

**[L] QA**
- Revisa as entregas do [C] e do [A].
- Cria `e2e/` (Playwright) com o teste "dev-login → vê o próprio nome → logout".

**Pronto quando:** `docker compose up -d`, `bootRun` e `pnpm dev` sobem tudo. O dev-login funciona no navegador e todos os testes passam.

---

## Fase 1: Equipes e convites
Critérios: seção 2.

**[C]**
- `team`: `Team`, `TeamMember` (OWNER, ADMIN ou MEMBER), `Invitation` (token, expira em 7 dias) e `TeamAccessPolicy`.
- Endpoints:
  - `POST/GET /api/teams`
  - `GET /api/teams/{id}/members`
  - `PATCH/DELETE /api/teams/{id}/members/{userId}`
  - `POST /api/teams/{id}/invitations`
  - `GET /api/invitations/{token}`
  - `POST /api/invitations/{token}/accept`
- E-mail de convite pelo port `NotificationSender`, com template e i18n.
- Limite de 50 convites por equipe por dia.

**[A]**
- Criar equipe e trocar de equipe ativa na barra lateral.
- Tela de membros, com convidar, mudar papel e remover.
- Página de aceitar convite (`/invite/:token`). Se o usuário não estiver logado, faz o login e volta para ela.

**[L]**
- Revisão, com foco no isolamento entre equipes e nas permissões por papel.
- E2E: "A convida B → B aceita → B vê a equipe".

### Fase 1: contrato e regras (definido pelo coordenador)

**Pendências da Fase 0 que entram primeiro [C]:**
- E-mail normalizado (trim + minúsculas) no login e nos convites.
- Um resolver único do usuário atual, que funcione para `OidcUser` e para o dev-login, e que todo controller use (`CurrentUser` → `UserId`).
- `/v3/api-docs` aberto só nos perfis `dev` e `test`.
- As credenciais padrão do banco saem do `application.yml` e vão para o `application-dev.yml`. Em produção, se faltar alguma variável, a aplicação não sobe.
- Um teste com os perfis `dev,prod`, em que o dev-login responde 404.
- Migration `V2`, que adiciona `created_at` e `updated_at` em `users`.
- `PATCH /api/me {locale}` (`pt-BR` | `en`), para o front gravar o idioma escolhido.

**Endpoints** (todos exigem login; o DTO da equipe já traz `myRole`):

| Método e rota | Quem pode | Resposta |
|---|---|---|
| `POST /api/teams {name}` | qualquer usuário (vira OWNER) | 201 `Team {id, name, myRole, memberCount, createdAt}` |
| `GET /api/teams` | — | `Team[]` das equipes de que o usuário participa |
| `GET /api/teams/{id}` | membro | `Team` |
| `PATCH /api/teams/{id} {name}` | OWNER, ADMIN | `Team` |
| `GET /api/teams/{id}/members` | membro | `Member[] {userId, name, email, avatarUrl, role, joinedAt}` |
| `PATCH /api/teams/{id}/members/{userId} {role}` | OWNER | `Member` |
| `DELETE /api/teams/{id}/members/{userId}` | OWNER e ADMIN removem MEMBER. OWNER remove qualquer um. Qualquer membro pode sair (é a própria saída) | 204 |
| `POST /api/teams/{id}/invitations {email, role}` | OWNER, ADMIN (ADMIN não convida como OWNER) | 201 `Invitation {id, email, role, status, expiresAt, invitedBy}` |
| `GET /api/teams/{id}/invitations` | OWNER, ADMIN | convites pendentes |
| `DELETE /api/teams/{id}/invitations/{invitationId}` | OWNER, ADMIN | 204 (revoga) |
| `GET /api/invitations/{token}` | qualquer usuário logado | `InvitationPreview {teamName, invitedByName, email, role, status, expiresAt}` |
| `POST /api/invitations/{token}/accept` | o usuário logado cujo e-mail é o do convite | `Team` |

**Regras:**
- A equipe sempre mantém pelo menos 1 OWNER. Rebaixar ou remover o último OWNER responde 409 com `code: "team.last_owner"`.
- Quem não é membro recebe **404** em qualquer rota da equipe. Membro sem permissão recebe **403**.
- Convite: o token tem 32 bytes em base64url e é derivado por HMAC a partir do id do convite (ADR 0006). O banco guarda **só o hash**. Expira em 7 dias. Convidar de novo o mesmo e-mail substitui o convite pendente. Convidar alguém que já é membro responde 409 `team.already_member`.
- Aceitar com outro e-mail responde 403 `invitation.email_mismatch`. Convite expirado ou revogado responde 410 `invitation.gone`.
- Limite de 50 convites por equipe a cada 24 h. Acima disso, responde 429 `invitation.rate_limited`.
- O módulo `team` publica o evento `InvitationCreated`, e o módulo `notification` envia o e-mail pelo `NotificationSender`:
  - template Thymeleaf em pt-BR e en (o idioma é o de quem convidou);
  - link `${APP_BASE_URL}/invite/{token}`.
- Toda resposta de erro tem `code` estável no ApiProblem. O front traduz pelo `code`.

**Front:**
- Rotas: `/teams/new`, `/teams/:teamId` (início da equipe), `/teams/:teamId/members` e `/invite/:token`.
- A equipe ativa fica na URL. A rota `/` redireciona para a última equipe usada (guardada no localStorage) ou, se não houver nenhuma, para `/teams/new`.
- Login a partir de `/invite/:token`: antes de ir para o login, o front guarda o caminho no sessionStorage. Depois do login, volta para ele.
- O idioma escolhido é gravado com `PATCH /api/me`.

## Fase 2: Quadros, status e tarefas (núcleo)
Critérios: seções 3 a 6 (sem subtarefas, comentários, anexos nem histórico).

**[C]**
- `board`: CRUD de `Board`, com os 3 status padrão criados junto, e CRUD e reordenação de `Status`. Só remove um status vazio.
- `task`: CRUD de `Task`, `POST /api/tasks/{id}/move {statusId, beforeTaskId?, afterTaskId?}`, fractional indexing e `@Version`.
- `GET /api/boards/{id}/tasks` com filtros: `status`, `assignee`, `priority`, `label`, `dueBy` e `q`.
- Etiquetas por quadro.

**[A]**
- Lista de quadros e criação de quadro.
- Visão kanban (dnd-kit) com atualização otimista e rollback se der erro.
- Visão lista: tabela ordenável e filtros na URL.
- Alternar entre as duas visões.
- Configuração dos status do quadro.
- Painel da tarefa (drawer) com os campos principais, e criação rápida de tarefa.

**[L]**
- Revisão.
- E2E: "criar quadro → criar tarefa → arrastar para Em andamento → recarregar → continua lá".

### Fase 2: contrato e regras (definido pelo coordenador)

**Detalhes da Fase 1 que entram primeiro [C]:**
- O `application-dev.yml` passa a valer **só** no perfil `dev`, e não mais em todo perfil diferente de `prod`.
- O `permitAll` de `POST /api/dev/login` vai para dentro do bloco do perfil.
- O e-mail de convite ganha uma parte `text/plain` e mostra o nome da equipe, o papel e a data de expiração.
- `hasMemberWithEmail` passa a fazer uma única consulta.

**Permissões:** todo membro da equipe cria, edita e move quadros, status, etiquetas e tarefas. **Excluir um quadro** é só para OWNER e ADMIN. **Excluir uma tarefa** é para o criador dela, OWNER ou ADMIN. Para quem não é membro, a resposta é sempre 404.

**Quadros e status:**

| Método e rota | Resposta |
|---|---|
| `POST /api/teams/{teamId}/boards {name, description?}` | 201 `Board` |
| `GET /api/teams/{teamId}/boards` | `BoardSummary[] {id, name, taskCount, updatedAt}` |
| `GET /api/boards/{boardId}` | `Board {id, teamId, name, description, statuses: Status[], labels: Label[], version, createdAt, updatedAt}` |
| `PATCH /api/boards/{boardId} {name?, description?, version}` | `Board` |
| `DELETE /api/boards/{boardId}` | 204 (apaga também as tarefas) |
| `POST /api/boards/{boardId}/statuses {name, category}` | 201 `Status {id, name, category, position, version}`, colocado no fim |
| `PATCH /api/statuses/{statusId} {name?, category?, version}` | `Status` |
| `PUT /api/boards/{boardId}/status-order {statusIds: [...]}` | `Status[]`. A lista precisa ter exatamente todos os status do quadro, senão responde 400 `status.order_mismatch` |
| `DELETE /api/statuses/{statusId}` | 204. Se o status tiver tarefas, 409 `status.not_empty`. Se for o último status do quadro, 409 `board.last_status` |

- `category` aceita `TODO`, `IN_PROGRESS` ou `DONE`.
- Um quadro novo nasce com 3 status, com os nomes no idioma de quem criou:
  - pt-BR: "A fazer" (TODO), "Em andamento" (IN_PROGRESS) e "Concluído" (DONE);
  - en: "To do", "In progress" e "Done".

**Etiquetas:**
- Rotas:
  - `GET /api/boards/{boardId}/labels`
  - `POST /api/boards/{boardId}/labels {name, color}`
  - `PATCH /api/labels/{id} {name?, color?}`
  - `DELETE /api/labels/{id}` (a etiqueta também sai das tarefas)
- `color` é uma destas chaves fixas: `gray`, `red`, `orange`, `yellow`, `green`, `teal`, `blue`, `indigo`, `purple`, `pink`. O front transforma a chave em cor.
- Os nomes são únicos dentro do quadro, sem diferenciar maiúsculas. Nome repetido responde 409 `label.duplicate_name`.

**Tarefas:**

| Método e rota | Resposta |
|---|---|
| `POST /api/boards/{boardId}/tasks {title, description?, statusId?, priority?, assigneeId?, dueDate?, labelIds?}` | 201 `Task`. Sem `statusId`, vai para o primeiro status. A tarefa entra no fim da coluna |
| `GET /api/boards/{boardId}/tasks?status=&assignee=&priority=&label=&dueBy=&q=` | `TaskSummary[]` |
| `GET /api/tasks/{taskId}` | `Task` |
| `PATCH /api/tasks/{taskId} {title?, description?, priority?, assigneeId?, dueDate?, labelIds?, version}` | `Task`. Versão desatualizada responde 409 `task.version_conflict` |
| `POST /api/tasks/{taskId}/move {statusId, afterTaskId?, beforeTaskId?}` | `Task` |
| `DELETE /api/tasks/{taskId}` | 204 |

- `TaskSummary` tem os campos:
  - `id`, `number`, `title`, `statusId`, `position`, `priority`;
  - `assignee {id, name, avatarUrl}?`, `dueDate`, `labels: Label[]`;
  - `creatorId`, `createdAt`, `updatedAt`, `version`.
- `Task` tem tudo do `TaskSummary`, mais `description`, `boardId` e `creator {id, name, avatarUrl}`.
- `number` é sequencial por quadro (1, 2, 3…) e aparece na interface como `#12`. É gerado sem colisão, mesmo com criações simultâneas.
- `priority` aceita `LOW`, `MEDIUM`, `HIGH` ou `URGENT`. O padrão é `MEDIUM`.
- Limites: `title` de 1 a 200 caracteres. `description` em markdown, com até 20.000 caracteres.
- **Semântica do PATCH:** campo ausente fica como está, e `null` limpa o valor (`assigneeId`, `dueDate`, `description`). `labelIds` substitui o conjunto inteiro.
- O responsável precisa ser membro da equipe. Se não for, responde 400 `task.assignee_not_member`. Etiqueta de outro quadro responde 400 `task.label_not_in_board`.
- **Mover:** `afterTaskId` é o card que fica logo **acima** do card movido, e `beforeTaskId` é o card logo **abaixo**. Sem nenhum dos dois, a coluna está vazia. Os dois precisam estar no `statusId` de destino, senão responde 400 `task.invalid_position`. Mover não exige `version`, mas incrementa a versão.
- **Filtros:**
  - `status`, `priority` e `label` podem se repetir, e valores repetidos são combinados com OU;
  - `assignee` aceita um uuid, `me` ou `none`;
  - `dueBy` é uma data ISO (`YYYY-MM-DD`) e é **inclusiva**: traz as tarefas com `dueDate <= dueBy`. Tarefas sem prazo ficam de fora. Na interface, aparece como "Prazo até" / "Due by";
  - `q` busca no título e na descrição, sem diferenciar maiúsculas.

  Filtros diferentes são combinados com E. O resultado vem ordenado pela posição do status e depois pela posição da tarefa.
- **Fractional indexing:**
  - a posição é uma string em base62, calculada no backend;
  - a coluna `position` usa `COLLATE "C"`, para a ordenação ser byte a byte;
  - o gerador de chaves tem testes unitários próprios;
  - se a chave crescer demais, a coluna é rebalanceada.
- **Eventos**, publicados já nesta fase (os listeners chegam nas Fases 3 a 5):
  - `TaskCreated`
  - `TaskChanged {taskId, boardId, actorId, at, changes: [{field, oldValue, newValue}]}`
  - `TaskMoved`
  - `TaskDeleted`

**Front:**
- **Rotas:**
  - a home da equipe lista os quadros;
  - o quadro fica em `/teams/:teamId/boards/:boardId`, com `?view=board|list` e os filtros na URL;
  - o painel da tarefa abre por `?task=<id>`, então o link pode ser compartilhado;
  - a configuração do quadro (status e etiquetas) fica em `/teams/:teamId/boards/:boardId/settings`.
- **Sidebar:** lista os quadros da equipe ativa.
- **Kanban:**
  - arrastar e soltar com dnd-kit, entre colunas e dentro da mesma coluna;
  - atualização otimista, com rollback e mensagem traduzida se der erro;
  - criação rápida no rodapé de cada coluna;
  - o card mostra o `#número`, o título, a prioridade, o avatar do responsável, o prazo (em vermelho se estiver vencido) e as etiquetas.
- **Lista:**
  - tabela com as colunas título, status, prioridade, responsável, prazo e atualização, ordenável no cliente;
  - usa a mesma barra de filtros do kanban.
- **Painel da tarefa:** edição de cada campo direto no painel. Ao receber 409, mostra um aviso e recarrega a tarefa.
- **Criação de tarefa:** um modal com todos os campos. A seção de hooks entra na Fase 4.

**E2E [L]:**
- O fluxo principal: criar um quadro, ver as 3 colunas, criar uma tarefa, arrastar para "Em andamento", recarregar e conferir que ela continua lá.
- Reordenar dentro da coluna.
- Filtrar por prioridade na lista.
- Configurar status:
  - criar, renomear e reordenar;
  - apagar um status vazio funciona;
  - apagar um status com tarefas responde 409.
- Quadro de outra equipe responde 404.

## Fase 3: Detalhes da tarefa
Critérios: seção 6 (subtarefas, comentários, anexos e histórico).

**[C]**
- Subtarefas (`parentId`, um nível só).
- Comentários.
- `TaskHistory`, gravado a cada mudança, e o evento `TaskChanged` com a lista de mudanças.
- Anexos: port `FileStorage` com adapter em disco local, limite de 25 MB e download autenticado.

**[A]**
- Seções do painel da tarefa: subtarefas com progresso, comentários, anexos (com upload por arrastar e soltar) e linha do tempo do histórico.
- Contadores no card.

**[L]**
- Revisão.
- E2E de comentários e anexos.

### Fase 3: contrato e regras (definido pelo coordenador)

**Permissões:** todo membro da equipe vê, cria e comenta. **Editar um comentário** é só para o autor dele. **Apagar um comentário** é para o autor, OWNER ou ADMIN. **Remover um anexo** é para quem enviou, OWNER ou ADMIN. Para quem não é membro, a resposta é sempre 404 (inclusive no download).

**Mudança no `move` da Fase 2:** sem `afterTaskId` nem `beforeTaskId`, a tarefa vai para o **fim** da coluna de destino (antes, isso só valia para coluna vazia). O resto continua como na Fase 2, sempre desconsiderando a própria tarefa movida:
- só `afterTaskId`: ele precisa ser o **último** card da coluna (soltar no fim);
- só `beforeTaskId`: ele precisa ser o **primeiro** card da coluna (soltar no topo);
- os dois: precisam estar lado a lado.

Um vizinho fora do status de destino, ou que não cumpra essas regras, responde 400 `task.invalid_position`.

**Subtarefas:**
- `POST /api/boards/{boardId}/tasks` passa a aceitar `parentId?`. A tarefa pai precisa estar no mesmo quadro e não pode ser subtarefa, senão responde 400 `task.invalid_parent`. O `parentId` não muda depois da criação.
- A subtarefa é uma tarefa como as outras: tem status, número, responsável etc. e **aparece no kanban e na lista**. O card mostra `↳ #<número do pai>`.
- `GET /api/tasks/{taskId}/subtasks` → `TaskSummary[]`, ordenado por `number`.
- Excluir a tarefa pai exclui as subtarefas, com um `TaskDeleted` para cada uma.
- Progresso: uma subtarefa conta como concluída quando o status dela é da categoria `DONE`.

**Novos campos:**
- `TaskSummary` ganha `parentId`, `parentNumber` (o `number` do pai, ou `null`; usado no `↳ #<número>` do card mesmo quando um filtro esconde o pai), `subtaskCount`, `subtaskDoneCount`, `commentCount` e `attachmentCount`, calculados na mesma consulta da lista, sem N+1.
- `Task` ganha `parent {id, number, title}?`.

**Comentários:**

| Método e rota | Resposta |
|---|---|
| `GET /api/tasks/{taskId}/comments` | `Comment[]`, do mais antigo para o mais novo |
| `POST /api/tasks/{taskId}/comments {body}` | 201 `Comment` |
| `PATCH /api/comments/{commentId} {body, version}` | `Comment`. Versão desatualizada responde 409 `comment.version_conflict` |
| `DELETE /api/comments/{commentId}` | 204 |

- `Comment {id, taskId, author {id, name, avatarUrl}, body, createdAt, editedAt?, version}`.
- `body` tem de 1 a 10.000 caracteres e não pode ficar vazio depois do trim. É renderizado do mesmo jeito que a descrição.
- Eventos: `CommentAdded`, `CommentEdited` e `CommentDeleted`, todos com `{commentId, taskId, boardId, actorId, at}`.

**Anexos:**

| Método e rota | Resposta |
|---|---|
| `GET /api/tasks/{taskId}/attachments` | `Attachment[]`, do mais novo para o mais antigo |
| `POST /api/tasks/{taskId}/attachments` (multipart, campo `file`) | 201 `Attachment` |
| `GET /api/attachments/{attachmentId}/content` | o arquivo |
| `DELETE /api/attachments/{attachmentId}` | 204 |

- `Attachment {id, taskId, fileName, size, contentType, uploader {id, name, avatarUrl}, createdAt}`.
- Limite de 25 MB por arquivo, conferido também no servidor. Acima disso, responde 413 `attachment.too_large`. Arquivo vazio responde 400 `attachment.empty`. No máximo 100 anexos por tarefa; acima disso, 409 `attachment.limit_reached`.
- Port `FileStorage` (`put`, `open`, `delete`, `deleteAll(prefix)`), com adapter em disco local em `${ATTACHMENTS_DIR}` (padrão `./data/attachments`). A chave de armazenamento é `tasks/{taskId}/{attachmentId}`, gerada no backend. **O nome enviado nunca vira caminho:** ele é guardado só como metadado, sem diretórios, sem caracteres de controle e com até 255 caracteres.
- **Download seguro**, porque o arquivo é servido na mesma origem da SPA:
  - sempre com `Content-Disposition: attachment` e `filename*=UTF-8''…`;
  - `X-Content-Type-Options: nosniff` e `Content-Security-Policy: sandbox`;
  - o `Content-Type` só é repassado se estiver numa lista segura (imagens png, jpeg, gif e webp, pdf e `text/plain`). Fora dela, vai `application/octet-stream`.
- **Consistência entre o banco e o disco:**
  - se a transação falhar depois de gravar o arquivo, o arquivo é apagado;
  - ao remover um anexo, o arquivo é apagado depois do commit;
  - um listener de `TaskDeleted` apaga `tasks/{taskId}/`. Isso cobre também a exclusão do quadro e da tarefa pai.
- `data/` fica no `.gitignore`.
- Eventos: `AttachmentAdded` e `AttachmentRemoved`, com `{attachmentId, taskId, boardId, actorId, at}`. Anexos e comentários **não** entram no `TaskChanged`. A Fase 4 decide se o gatilho "qualquer mudança" também escuta os eventos de comentário e de anexo.

**Histórico:**
- Tabela `task_history {id, task_id, actor_id, field, old_value jsonb, new_value jsonb, at}`, com `ON DELETE CASCADE` a partir da tarefa. É gravada **na mesma transação** da mudança, dentro do módulo `task`.
- `GET /api/tasks/{taskId}/history` → `HistoryEntry[] {id, actor {id, name, avatarUrl}, at, field, oldValue, newValue}`, do mais novo para o mais antigo.
- Os valores são uma **foto do momento da mudança**, então o histórico continua legível mesmo depois de renomear um status ou de alguém sair da equipe:

  | `field` | `oldValue` / `newValue` |
  |---|---|
  | `created` | `null` / `null` |
  | `title`, `description` | string ou `null` |
  | `priority` | `LOW` \| `MEDIUM` \| `HIGH` \| `URGENT` |
  | `dueDate` | `YYYY-MM-DD` ou `null` |
  | `status` | `{id, name}` |
  | `assignee` | `{id, name}` ou `null` |
  | `labels` | `[{id, name, color}]` |
  | `attachment` | `{id, fileName}` ou `null` (`null` no `old` = adicionado; `null` no `new` = removido) |

- Mudar só a posição dentro da mesma coluna não entra no histórico. Os comentários também não, porque já têm a própria lista.
- O OpenAPI descreve `oldValue` e `newValue` como `oneOf` dessas formas, para o front ter tipos gerados.
- O evento `TaskChanged` da Fase 2 continua igual.

**Front:**
- O painel da tarefa ganha as seções abaixo da descrição:
  - **Subtarefas:** barra de progresso (`2/5`), lista com checkbox, status e responsável, e um campo para criar uma subtarefa rápida. Marcar o checkbox move a subtarefa para o primeiro status `DONE` do quadro, e desmarcar a leva para o primeiro status `TODO`, sempre para o fim da coluna. Sem status `DONE` no quadro, o checkbox fica desabilitado, com uma dica do motivo. Clicar numa subtarefa abre ela no mesmo painel (`?task=<id>`), com um link de volta para o pai.
  - **Anexos:** área para soltar arquivos e um botão para escolher. O limite de 25 MB é conferido antes do envio, com mensagem traduzida. A lista mostra o nome, o tamanho, quem enviou, a data, o link de download e o botão de remover (só para quem pode).
  - **Atividade:** abas "Comentários" e "Histórico". Nos comentários, dá para escrever, editar e apagar (de acordo com as permissões), e o comentário editado mostra "(editado)". O histórico é uma linha do tempo com frases traduzidas, como "Ana mudou o status de A fazer para Em andamento".
- O card do kanban e a lista mostram os contadores que forem maiores que zero: subtarefas (`2/5`), comentários e anexos.
- Datas relativas ("há 5 min") com `Intl.RelativeTimeFormat` no idioma atual.

**E2E [L]:**
- Comentar, editar o próprio comentário (aparece "(editado)") e apagar. Outro membro não vê os botões de editar.
- Enviar um anexo, baixar (o conteúdo bate com o enviado) e remover. Um arquivo acima de 25 MB é recusado pelo front, e a API responde 413 quando o arquivo vai direto.
- Criar uma subtarefa, marcar como concluída e ver o progresso no pai e no card.
- O histórico mostra a mudança de status e de prioridade.
- Comentários, anexos e download de outra equipe respondem 404.

## Fase 4: Hooks de notificação
Critérios: seção 7.

**[C]**
- `notification`: `Hook` e `HookRecipient`.
- Hooks criados junto com a tarefa (`POST /api/tasks` aceita `hooks[]`) e CRUD em `/api/tasks/{id}/hooks`, só para o criador.
- Listener de `TaskChanged`: avalia o gatilho, filtra os destinatários que ainda são membros da equipe e envia.
- Template de e-mail com i18n, mostrando o que mudou e o link.
- Reprocessamento dos eventos que falharam.

**[A]**
- Seção de hooks no formulário de criação e no painel da tarefa (visível só para o criador): escolha do gatilho, do status-alvo e dos destinatários entre os membros da equipe.

**[L]**
- Revisão.
- E2E com a API do Mailpit: "mover para Concluído → e-mail chega para os destinatários".

## Fase 5: Tempo real e concorrência
Critérios: seções 8 e 11.

**[C]**
- `realtime`: `GET /api/boards/{id}/events` (SSE), com a permissão conferida.
- Publicação dos eventos depois do commit.
- Heartbeat a cada 25 s.

**[A]**
- Hook `useBoardEvents`: invalida as queries e reconecta automaticamente.
- Ao receber 409, mostra um diálogo de conflito com a opção de recarregar.

**[L]**
- E2E com dois navegadores: o que A move aparece para B.
- Teste do cenário de conflito.

## Fase 6: Acabamento
- **[A]** i18n completo (auditoria das strings fixas), estados vazios e de carregamento, layout mobile sem quebrar e acessibilidade básica.
- **[C]** Actuator e health, logs estruturados com id de correlação, e índices no banco a partir dos filtros.
- **[L]** Rodada final de E2E e checklist completo dos critérios de aceite.
- **[M]** CI completa e documento de deploy. A escolha de hospedagem e de provedor de e-mail e arquivos fica pendente com o usuário.
