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
  - o `Content-Type` só é repassado se estiver numa lista segura (imagens png, jpeg, gif e webp, pdf e `text/plain`). Fora dela, vai `application/octet-stream`;
  - `Cache-Control: private, no-cache` e `ETag: "<attachmentId>"`. O navegador guarda o arquivo, mas sempre revalida: a permissão é conferida a cada uso, e só então a API responde 304. Um anexo ainda autorizado cujo arquivo sumiu do disco pode responder 304 a quem já o tem.
- **Prévia no front:** imagens (png, jpeg, gif e webp), PDF (pdf.js, em canvas), vídeo, áudio e texto puro. SVG e HTML **nunca** são abertos como documento. Vídeo e áudio viram `blob:` com um tipo da lista permitida, por isso a CSP tem `media-src 'self' blob:`.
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
- `Hook` e `HookRecipient` no módulo `task` (configuração) e entrega no `notification` (ADR 0007).
- Hooks criados junto com a tarefa (`POST /api/tasks` aceita `hooks[]`) e CRUD em `/api/tasks/{id}/hooks`, só para o criador.
- Listener de `TaskChanged`: avalia o gatilho, filtra os destinatários que ainda são membros da equipe e envia.
- Template de e-mail com i18n, mostrando o que mudou e o link.
- Reprocessamento dos eventos que falharam.

**[A]**
- Seção de hooks no formulário de criação e no painel da tarefa (visível só para o criador): escolha do gatilho, do status-alvo e dos destinatários entre os membros da equipe.

**[L]**
- Revisão.
- E2E com a API do Mailpit: "mover para Concluído → e-mail chega para os destinatários".

### Fase 4: contrato e regras (definido pelo coordenador)

**Arquitetura (ADR 0007):** a configuração dos hooks (`Hook` e `HookRecipient`) fica no módulo **`task`**, e a entrega fica no **`notification`**. Isso evita o ciclo entre os dois módulos e permite criar a tarefa e os hooks na mesma transação.

**Permissões:**
- Só o **criador da tarefa** vê, cria, edita e remove os hooks dela. Outro membro recebe 403 `hook.forbidden`, e quem não é membro recebe 404.
- OWNER e ADMIN não têm exceção.
- Se o criador sair da equipe, os hooks continuam disparando para os destinatários que ainda são membros.

**Modelo:**
- `Hook {id, taskId, trigger, targetStatusId, channel, active, recipients, version, createdAt}`.
- `trigger` aceita `STATUS_CHANGED_TO` ou `ANY_CHANGE`. `channel` aceita só `EMAIL` por enquanto (é opcional na entrada, e o padrão é `EMAIL`).
- `targetStatusId` é obrigatório com `STATUS_CHANGED_TO`, senão responde 400 `hook.target_status_required`. Precisa ser um status do quadro da tarefa, senão responde 400 `hook.invalid_status`. Com `ANY_CHANGE`, é gravado como `null`.
- `recipients: [{userId, name, avatarUrl, isMember}]`. Na entrada vai `recipientIds: uuid[]`, com 1 a 50 ids, sem repetição. Todos precisam ser membros da equipe quando a lista é enviada (no `POST`, ou num `PATCH` com `recipientIds`), senão responde 400 `hook.recipient_not_member`. Um `PATCH` sem `recipientIds` mantém a lista como está e não revalida, então ativar, desativar ou trocar o gatilho funciona mesmo com um ex-membro na lista. Quem sai da equipe continua na lista com `isMember: false` e deixa de receber.
- No máximo 10 hooks por tarefa. Acima disso, responde 409 `hook.limit_reached`.
- Excluir a tarefa exclui os hooks dela. Excluir um status (o que só é possível com ele vazio) exclui os hooks que apontam para ele.
- Os hooks são só da tarefa em que foram criados: a mudança numa subtarefa não dispara os hooks do pai.

**Endpoints:**

| Método e rota | Resposta |
|---|---|
| `POST /api/boards/{boardId}/tasks {…, hooks?: HookInput[]}` | 201 `Task`. Tarefa e hooks são criados na **mesma transação**: um hook inválido recusa tudo |
| `GET /api/tasks/{taskId}/hooks` | `Hook[]`, do mais antigo para o mais novo |
| `POST /api/tasks/{taskId}/hooks HookInput` | 201 `Hook` |
| `PATCH /api/hooks/{hookId} {trigger?, targetStatusId?, recipientIds?, active?, version}` | `Hook`. Versão desatualizada responde 409 `hook.version_conflict` |
| `DELETE /api/hooks/{hookId}` | 204 |

- `HookInput {trigger, targetStatusId?, recipientIds, channel?}`.

**Quando dispara:**
- **`STATUS_CHANGED_TO`:** quando a tarefa entra no status-alvo, vindo de outro status. Isso pode acontecer pelo `move` ou pelo painel.
- **`ANY_CHANGE`:** em qualquer destes casos:
  - `TaskChanged` com pelo menos um campo além de `position` (reordenar na mesma coluna **não** dispara);
  - `CommentAdded`;
  - `AttachmentAdded` e `AttachmentRemoved`.

  Editar ou apagar um comentário não dispara.
- **Quem dispara:** a mudança de **qualquer pessoa**, inclusive o próprio criador ou o destinatário.
- **Destinatários de cada evento:** a união dos destinatários de todos os hooks ativos que batem com o evento. Cada pessoa recebe **um e-mail por evento**, mesmo que vários hooks batam.

**Entrega confiável (ADR 0004 + 0007):**
- Os eventos `TaskChanged`, `CommentAdded`, `AttachmentAdded` e `AttachmentRemoved` ganham um `eventId` (UUID v7).
- O listener do `notification` (`@ApplicationModuleListener`):
  - avalia os hooks;
  - grava uma linha em `notification_deliveries` por destinatário, com chave única `(event_id, recipient_id)` e `ON CONFLICT DO NOTHING`. Reprocessar o mesmo evento não duplica nada;
  - guarda um `payload jsonb` com a **foto do momento**: número, título e quadro da tarefa, nome de quem mudou, as mudanças com valores legíveis (nome do status, do responsável e das etiquetas), o trecho do comentário ou o nome do arquivo.
- Um job agendado (`opendashboard.notifications.delivery-interval`, padrão `PT5S`) faz o envio:
  - pega as entregas pendentes com `FOR UPDATE SKIP LOCKED`;
  - **confere de novo se o destinatário ainda é membro** e, se não for, marca `SKIPPED`;
  - renderiza no idioma **atual** do destinatário e envia;
  - marca `SENT`, ou agenda nova tentativa com backoff exponencial. Depois de 5 falhas, marca `FAILED`. O número máximo de tentativas é configurável.
- Uma falha no envio nunca afeta a mudança na tarefa. A tarefa já foi gravada antes, e a entrega roda em outra transação.
- Os eventos cujo listener falhou são reprocessados como no convite: no restart e por um job que usa `FailedEventPublications`, filtrando por esses eventos.
- O log não grava o conteúdo do e-mail nem o endereço do destinatário, só ids e o tipo do erro.

**E-mail** (Thymeleaf, com parte `text/plain` e parte HTML, em pt-BR e en):
- **Assunto:** `#<número> <título>`, mais um resumo traduzido. Exemplos: "Ana moveu para Concluído", "Ana alterou 2 campos", "Ana comentou", "Ana anexou relatorio.pdf".
- **Corpo:**
  - o quadro;
  - quem mudou;
  - quando (data e hora no idioma do destinatário, em UTC e com a indicação "UTC");
  - a lista "campo: antes → depois", com prioridade traduzida e datas localizadas. A descrição aparece só como "descrição alterada", sem o texto. O trecho do comentário tem até 500 caracteres;
  - o botão ou link `${APP_BASE_URL}/teams/{teamId}/boards/{boardId}?task={taskId}`.
- Todo texto vindo do usuário (título, comentário, nomes) é escapado no HTML, e as quebras de linha são removidas do assunto.
- Sem agrupamento nesta fase: cada evento gera o próprio e-mail.

**Front:**
- **No modal de criação de tarefa:** uma seção recolhível "Notificações", com uma lista de hooks. Cada hook tem:
  - o gatilho ("Movida para o status…" ou "Qualquer mudança");
  - o status-alvo, quando o gatilho pede;
  - os destinatários, escolhidos entre os membros da equipe, com o próprio usuário pré-selecionado.

  Dá para adicionar e remover hooks antes de salvar. Os hooks vão em `hooks[]` no `POST`.
- **No painel da tarefa:** a seção "Notificações", **visível só para o criador** (`creatorId` igual ao usuário atual). Ela lista os hooks, com criar, editar, ativar e desativar e remover. Um destinatário com `isMember: false` aparece riscado, com a dica "não está mais na equipe". Um 409 recarrega a lista e mostra um aviso.
- Os erros `hook.*` são traduzidos pelo `code`.

**E2E [L]** (Mailpit em `:8025`):
- Criar uma tarefa com o hook "movida para Concluído" para A e B, mover a tarefa e conferir que **um** e-mail chega para cada um, no idioma de cada destinatário, com o link certo.
- `ANY_CHANGE`:
  - mudar a prioridade dispara;
  - comentar dispara;
  - reordenar na mesma coluna **não** dispara.
- Um destinatário removido da equipe não recebe mais.
- Um membro que não é o criador recebe 403 nas rotas de hooks e não vê a seção no painel. Outra equipe recebe 404.
- Um hook inválido no `POST` da tarefa recusa a criação, e a tarefa não aparece no quadro.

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

### Fase 5: contrato e regras (definido pelo coordenador)

**Eventos novos nos outros módulos [C]:**
- `board` passa a publicar:
  - `BoardUpdated {boardId, teamId, actorId, at}`: nome ou descrição do quadro, status (criar, editar, reordenar, apagar) e etiquetas (criar, editar, apagar);
  - `BoardDeleted {boardId, teamId, actorId, at}`.
- `team` passa a publicar `MemberRemoved {teamId, userId, actorId, at}`, tanto quando alguém é removido quanto quando a pessoa sai.
- Os eventos ficam na API pública de cada módulo. O `realtime` só escuta e nunca chama os outros módulos para escrever nada.

**Endpoint:** `GET /api/boards/{boardId}/events` → `text/event-stream`.
- **Acesso:**
  - a permissão é conferida ao abrir a conexão. Quem não é membro recebe 404, e quem não está logado recebe 401 em JSON, como no resto da API;
  - ao receber `MemberRemoved`, as conexões dessa pessoa nos quadros da equipe são **fechadas na hora**;
  - ao receber `BoardDeleted`, o servidor envia o evento `board.deleted` e fecha as conexões do quadro.
- **Duração e heartbeat:**
  - cada conexão dura no máximo **30 min**. Depois, o servidor fecha, o navegador reconecta e a permissão é conferida de novo;
  - um heartbeat a cada **25 s**, como comentário SSE (`: ping`);
  - logo ao conectar, o servidor envia `event: ready`.
- **Headers:** `Cache-Control: no-cache` e `X-Accel-Buffering: no`, para nenhum proxy segurar o stream.
- **Limite:** até 10 conexões abertas por usuário. A 11ª fecha a mais antiga (não recusa a nova), porque abas fechadas sem aviso não podem travar o usuário.
- **Desligamento:** as conexões são encerradas no shutdown, para o graceful shutdown não ficar esperando.
- **Implementação:**
  - fica atrás do port `RealtimePublisher` (ADR 0003), com adapter em memória (uma instância);
  - o emitter é assíncrono, sem prender uma thread por conexão;
  - um cliente lento ou com erro é descartado sem afetar os outros.

**Formato:** cada mensagem tem `event: <tipo>` e `data: <json>`. O evento é só um aviso. O front busca os dados de novo.

| Origem | `event` | `data` |
|---|---|---|
| `TaskCreated` | `task.created` | `{taskId, parentId, actorId}` |
| `TaskChanged` | `task.updated` | `{taskId, parentId, actorId, version}` |
| `TaskMoved` | `task.moved` | `{taskId, parentId, actorId, version}` |
| `TaskDeleted` | `task.deleted` | `{taskId, parentId, actorId}` |
| `CommentAdded`/`Edited`/`Deleted` | `task.comments_changed` | `{taskId, actorId}` |
| `AttachmentAdded`/`Removed` | `task.attachments_changed` | `{taskId, actorId}` |
| `BoardUpdated` | `board.updated` | `{boardId, actorId}` |
| `BoardDeleted` | `board.deleted` | `{boardId, actorId}` |

- O `parentId` vai quando a tarefa é subtarefa, para o front atualizar os contadores do pai. Se `TaskCreated`, `TaskDeleted` e `TaskMoved` não tiverem esse dado, ele é acrescentado aos eventos.
- Quando a origem já traz um `version` (como `task.version` em `task.updated` e `task.moved`), ele é repassado.
- **Publicação depois do commit** (`@TransactionalEventListener(phase = AFTER_COMMIT)` ou equivalente). Um rollback nunca gera aviso.
- **Sem replay:** não há `Last-Event-ID`. Quem reconecta ressincroniza buscando tudo de novo, então perder um aviso é aceitável.
- O realtime **não** usa o outbox persistente para garantir entrega. Se o Modulith registrar a publicação, ela precisa terminar concluída.
- Os hooks não geram aviso, porque só o criador os vê.

**Front:**
- O hook `useBoardEvents(boardId)` fica ativo na página do quadro, em qualquer visão, e com o painel da tarefa aberto. Ele usa `EventSource('/api/boards/{id}/events')`.
- **O que cada aviso invalida:**
  - `task.*`: a lista de tarefas do quadro (todas as variações de filtro) e o detalhe da tarefa;
  - `task.comments_changed`: os comentários e o histórico;
  - `task.attachments_changed`: os anexos e o histórico;
  - quando houver `parentId`: também o pai e as subtarefas dele;
  - `board.updated`: o quadro (status e etiquetas) e a lista de quadros da barra lateral;
  - `board.deleted`: aviso traduzido e volta para a home da equipe.
- **Agrupamento:** as invalidações que chegam juntas são agrupadas (cerca de 300 ms), para evitar uma rajada de requisições.
- **Durante um arraste** no kanban, as invalidações ficam guardadas e são aplicadas quando o arraste termina. O card nunca pode pular durante o arraste.
- **Reconexão:**
  - quando a conexão cai, o `EventSource` reconecta sozinho;
  - todo `ready` que chega **depois de uma queda** invalida tudo do quadro;
  - se a conexão for fechada de vez (401, 404 ou quadro apagado), o front não insiste: com 401, vai para o login; com 404, vai para a home da equipe;
  - para os outros erros, a reconexão espera de 1 s até 30 s, com backoff.
- **Indicador discreto no topo do quadro:** "Ao vivo" quando a conexão está ativa e "Reconectando…" quando caiu, com o texto também para leitores de tela.
- **Edição em andamento não é sobrescrita:**
  - se chega um aviso sobre a tarefa aberta enquanto a pessoa edita um campo (com rascunho alterado), o rascunho fica;
  - o painel mostra a faixa "Esta tarefa foi alterada por outra pessoa", com o botão "Recarregar";
  - os campos que não estão sendo editados são atualizados normalmente.

**Diálogo de conflito (critério 11):**
- O componente `ConflictDialog` é usado em todo 409 `*.version_conflict`: tarefa, comentário, hook, quadro e status.
- **Conteúdo:**
  - o título traduzido "Outra pessoa salvou antes de você";
  - **o valor que a pessoa tentou salvar**, com o botão "Copiar", para nada se perder;
  - os botões "Recarregar" (busca a versão atual e descarta a edição local) e "Cancelar" (fecha o diálogo e mantém o rascunho, sem salvar).
- O aviso simples da Fase 2 dá lugar a esse diálogo.

**E2E [L]** (dois contextos de navegador, A e B, na mesma equipe):
- **Kanban:**
  - A cria uma tarefa e B a vê no kanban **sem recarregar**, em até 5 s;
  - A move a tarefa e ela muda de coluna para B;
  - A renomeia um status e B vê o nome novo.
- **Painel:**
  - A comenta e B, com o mesmo painel aberto, vê o comentário e o contador;
  - A anexa um arquivo e B vê o anexo.
- **Edição simultânea:**
  - B está editando o título, sem salvar, e A muda a prioridade. B continua com o rascunho, vê a faixa de aviso e a prioridade atualizada;
  - A e B editam o título, A salva primeiro e B salva depois. B vê o diálogo com o texto dele, clica em "Recarregar" e vê o título de A.
- **Conexão:**
  - A apaga o quadro e B volta para a home da equipe, com o aviso;
  - B é removido da equipe e a conexão dele fecha. Ao reconectar, B recebe 404;
  - quem não é membro recebe 404 em `/events`, e quem não está logado recebe 401.
- **Teste de backend [C]:** o heartbeat é emitido. Por configuração, o intervalo pode ser reduzido nos testes.

## Fase 6: Acabamento
- **[A]** i18n completo (auditoria das strings fixas), estados vazios e de carregamento, layout mobile sem quebrar e acessibilidade básica.
- **[C]** Actuator e health, logs estruturados com id de correlação, e índices no banco a partir dos filtros. Limpeza por idade das entregas concluídas em `notification_deliveries`, porque o payload guarda nomes e trechos de comentário.
- **[L]** Rodada final de E2E e checklist completo dos critérios de aceite.
- **[M]** CI completa e documento de deploy. A escolha de hospedagem e de provedor de e-mail e arquivos fica pendente com o usuário.

### Fase 6: contrato e regras (definido pelo coordenador)

**Primeiro: CI verde [C] + [L].** A CI está vermelha desde a Fase 2. O dev-login usa o `Locale` da requisição, e sem `Accept-Language` o Spring cai no locale da JVM: `pt` na máquina local e `en` no runner. Com isso, os quadros nascem com status em inglês e 4 E2E falham só na CI.
- **[C]** O idioma padrão é fixo, `en` (`spring.web.locale: en` e o resolver `accept-header`), e nunca depende da JVM. Um teste garante isso: dev-login sem `Accept-Language` grava `en`, e com `pt-BR` grava `pt-BR`.
- **[L]** Todo contexto de API dos E2E envia `Accept-Language: pt-BR` (`extraHTTPHeaders`), e não só o navegador. Para provar, rode a suíte localmente com `LANG=en_US.UTF-8` **e** com a JVM do backend em inglês (`JAVA_TOOL_OPTIONS='-Duser.language=en -Duser.country=US'`).
- **[M]** A CI passa a rodar o backend do job de E2E com a JVM em inglês e o `TZ=UTC`, para reproduzir o pior caso. A partir daqui, toda fase só fecha com a run do GitHub verde.

**Backend [C]:**
- **Health:**
  - só `health` fica exposto, em `/actuator/health`, com os grupos `liveness` e `readiness`. Sem detalhes para quem é de fora (`show-details: never`), e o resto do actuator fica fechado;
  - a rota é `permitAll` e responde JSON sem sessão;
  - o readiness depende do banco, mas **não** do SMTP (`management.health.mail.enabled: false`). Uma falha no e-mail não pode tirar a aplicação do ar.
- **Correlação:**
  - um filtro lê o `X-Request-Id` (aceito se tiver até 64 caracteres `[A-Za-z0-9-]`), ou gera um UUID;
  - o id vai para o MDC como `requestId` e volta no header de resposta;
  - os listeners assíncronos e os jobs colocam no MDC o `eventId` ou o `deliveryId`.
- **Logs estruturados:**
  - no perfil `prod`, os logs saem em JSON (`logging.structured.format.console: ecs`);
  - em dev, continuam em texto;
  - nenhum log grava e-mail, token, corpo de comentário nem nome de arquivo.
- **Índices** (`V8`), justificados com `EXPLAIN` nos filtros de `GET /api/boards/{id}/tasks`:
  - pelo menos `tasks (board_id, assignee_id)`, `tasks (board_id, priority)` e `tasks (board_id, due_date)`, além do que a coluna `(status_id, position)` já cobre;
  - para o `q`, um índice `pg_trgm` (GIN) em `title` e `description`, com `CREATE EXTENSION IF NOT EXISTS pg_trgm`;
  - descreva no relatório o plano de execução antes e depois.
- **Retenção:**
  - um job diário apaga as entregas de `notification_deliveries` em `SENT`, `SKIPPED` ou `FAILED` com mais de 30 dias (`opendashboard.notifications.retention`, padrão `P30D`);
  - as publicações **concluídas** do Event Publication Registry também são apagadas: `spring.modulith.events.completion-mode: delete`, ou um job equivalente, se o `delete` atrapalhar o reprocessamento. Justifique a escolha;
  - os convites expirados ou revogados há mais de 30 dias são apagados.
- **Produção:**
  - no perfil `prod`, a aplicação não sobe se faltar `DB_*`, `GOOGLE_CLIENT_*`, `INVITATION_TOKEN_SECRET`, `APP_BASE_URL` ou `MAIL_FROM`;
  - `server.shutdown: graceful`, com 20 s de espera.
- **`backend/Dockerfile`** em vários estágios:
  - build com o wrapper e imagem final com JRE 25, rodando como usuário sem privilégios;
  - `HEALTHCHECK` em `/actuator/health/liveness`;
  - anexos num volume `/data/attachments` (`ATTACHMENTS_DIR`).

**Frontend [A]:**
- **i18n:**
  - o ESLint ganha uma regra que **falha com texto fixo em JSX e em atributos** visíveis (`aria-label`, `title`, `placeholder` e `alt`), como `eslint-plugin-i18next` com `no-literal-string` no modo `jsx-text-only` mais os atributos;
  - um teste no Vitest garante que pt-BR e en têm exatamente as mesmas chaves, sem chave vazia;
  - corrija o que a regra apontar.
- **Estados:**
  - **carregando:** skeleton no quadro, na lista, no painel da tarefa e na lista de quadros, sem pular o layout;
  - **vazio:** sem equipes, sem quadros, coluna sem tarefas, filtro sem resultado, e nenhum comentário, anexo, histórico ou hook. Sempre um texto curto e, quando fizer sentido, a ação principal;
  - **erro:** mensagem traduzida com "Tentar de novo".
- **Rota desconhecida:** uma página 404 traduzida, com link para o início.
- **Mobile** (até 390 px de largura, sem quebrar):
  - a barra lateral vira um menu (drawer);
  - o kanban rola na horizontal só dentro do container dele;
  - a lista vira uma tabela com rolagem horizontal própria;
  - o painel da tarefa e os modais ocupam a tela inteira;
  - o `body` nunca tem rolagem horizontal.
- **Acessibilidade básica:**
  - landmarks (`header`, `nav` e `main`) e um link "Pular para o conteúdo";
  - foco visível em tudo;
  - todo controle com nome acessível;
  - contraste AA nas cores das etiquetas e das prioridades;
  - `prefers-reduced-motion` respeitado.
- **`frontend/Dockerfile` e `frontend/nginx.conf`:**
  - build estático servido pelo nginx, com fallback da SPA para o `index.html`;
  - proxy de `/api`, `/oauth2`, `/login/oauth2` e `/logout` para o backend, com os headers `X-Forwarded-*`;
  - para o `/api/boards/*/events`: `proxy_buffering off`, `proxy_read_timeout` acima de 30 min e `Connection ''`;
  - `client_max_body_size 26m`;
  - headers de segurança: CSP sem `unsafe-inline` em script, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` e `frame-ancestors 'none'`;
  - cache longo para `/assets/*` e `no-cache` para o `index.html`.

**Markdown [A]** (critério 6.1; lacuna apontada pelo checklist):
- A descrição da tarefa e os comentários são mostrados **renderizados**:
  - modo leitura por padrão, e clicar ou usar o botão "Editar" abre o textarea;
  - o comentário em edição tem as abas "Escrever" e "Visualizar".
- **Segurança:**
  - `react-markdown` com `remark-gfm`, **sem** `rehype-raw`, ou seja, HTML cru aparece como texto;
  - links só com `http:`, `https:` e `mailto:`, abertos com `target="_blank"` e `rel="noopener noreferrer nofollow"`;
  - **imagens não são carregadas**: viram link com o texto alternativo, para evitar pixel de rastreio e respeitar a CSP.
- **Estilo:** contido (títulos menores, listas, código e citação) e coerente com o design system.

**QA [L]:**
- **Acessibilidade:** `@axe-core/playwright` nas telas de login, home da equipe, kanban, lista, painel da tarefa (com as abas), configurações do quadro e membros, com **zero violações `serious` ou `critical`**.
- **Mobile:** smoke com viewport 390×844 cobrindo login → quadro → abrir tarefa → comentar, sem rolagem horizontal no `body`.
- **Idioma:** smoke em en, trocando o idioma e conferindo que nenhum texto em pt aparece nas telas principais.
- **Checklist de aceite:** para cada critério do `docs/01`, aponte o teste que o cobre (arquivo:linha) ou como foi verificado à mão, e mande a lista ao coordenador. O coordenador marca os checkboxes.

**Coordenador [M]:**
- Ajustes na CI (JVM em inglês e `TZ=UTC` no job de E2E, e build das duas imagens Docker no CI, sem publicar).
- `docs/04-deploy.md`:
  - as variáveis de ambiente;
  - as duas imagens;
  - um exemplo de `compose` de produção (proxy nginx do front, API, Postgres e volume de anexos);
  - o redirect do Google OAuth;
  - backup do Postgres e dos anexos;
  - um checklist antes de subir.
- A escolha de hospedagem e de provedor de e-mail e de arquivos fica com o usuário.

## Fase 7: Acesso de LLMs por MCP (ADR 0008)

**Objetivo:** uma LLM conectada com um token pessoal lista equipes, quadros e tarefas e **cria, edita e move tarefas** em nome do usuário. Tudo que ela faz aparece no histórico como feito pelo próprio usuário.

**Donos nesta fase:** **[C]** Codex (backend), **[A]** Antigravity (frontend), **[M]** coordenador (serviço `mcp/`, compose e docs) e **[L]** Lince (revisão e E2E).

### Contrato da API (definido pelo coordenador)

**Tokens pessoais [C]:** só com a sessão do navegador. Com token, todas estas rotas respondem 403 `auth.token_scope`.

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /api/me/access-tokens` | | `200 AccessToken[]`, os ativos, do mais novo para o mais velho |
| `POST /api/me/access-tokens` | `{name: string(1..80), expiresInDays?: 30 \| 90 \| 365 \| null}` (null = não expira) | `201 CreatedAccessToken` |
| `DELETE /api/me/access-tokens/{id}` | | `204` (revoga). O token de outra pessoa responde 404 |

- **Tipos:**
  - `AccessToken = {id, name, prefix, createdAt, lastUsedAt: Instant|null, expiresAt: Instant|null}`;
  - `CreatedAccessToken = AccessToken & {token}`.
- **Prefixo:** `odp_` mais os 6 primeiros caracteres do segredo, por exemplo `odp_a1B2c3`.
- **Limite:** 20 tokens ativos por usuário. Acima disso, 400 `access_token.limit_reached`.
- **Último uso:** `lastUsedAt` é gravado no máximo uma vez por minuto por token, para não escrever no banco a cada request.

**Autenticação por token [C]:**
- **Header `Authorization: Bearer odp_…`:**
  - autentica pelo token e **ignora a sessão do cookie**;
  - não exige CSRF;
  - não cria sessão nem devolve `Set-Cookie`.
- **Respostas de erro:**
  - token desconhecido, revogado ou expirado: `401 auth.invalid_token`, com `WWW-Authenticate: Bearer`;
  - outro esquema no header `Authorization`: segue o fluxo normal da sessão.
- **Escopo:** com token, só estas rotas passam. Qualquer outra responde 403 `auth.token_scope`.
  - `GET /api/me`
  - `GET /api/teams`, `GET /api/teams/{id}`, `GET /api/teams/{id}/members`
  - `GET /api/teams/{teamId}/boards`, `GET /api/boards/{boardId}`, `GET /api/boards/{boardId}/labels`
  - `GET` e `POST /api/boards/{boardId}/tasks`
  - `GET` e `PATCH /api/tasks/{taskId}`, `POST /api/tasks/{taskId}/move`
  - `GET /api/tasks/{taskId}/subtasks`, `GET /api/tasks/{taskId}/comments`
- **Limite de uso:** 300 requests por minuto por token, em memória e com teto de memória (descarta janelas antigas). Acima disso, `429 auth.rate_limited`, com `Retry-After`. Uma ferramenta do MCP pode fazer até 4 requests, então isso dá cerca de 75 ações por minuto.
- **Migration:** `V9__personal_access_tokens.sql`, com a tabela `personal_access_tokens`:
  - colunas `id`, `user_id` (FK), `name`, `token_hash` (`bytea`, único), `prefix`, `created_at`, `last_used_at`, `expires_at` e `revoked_at`;
  - índice por `user_id`.
- **Testes:**
  - token válido lê e altera;
  - token de outra equipe recebe 404;
  - token revogado ou expirado recebe 401;
  - rota fora do escopo recebe 403, incluindo `DELETE /api/tasks/{id}` e as rotas de tokens;
  - POST com token e sem CSRF passa;
  - cookie de sessão junto com token inválido recebe 401, e não usa a sessão;
  - nenhum `Set-Cookie` na resposta;
  - o histórico registra o usuário dono do token;
  - o limite de 300 por minuto responde 429.
- Atualize o `openapi.json`, com o esquema de segurança `bearerAuth` documentado.

### Serviço `mcp/` [M]
- Node 26, TypeScript strict, pnpm, `@modelcontextprotocol/sdk` (Streamable HTTP, stateless, respostas JSON), openapi-fetch e Vitest.
- **Rotas:**
  - `POST /mcp`:
    - sem `Authorization: Bearer odp_…`, responde 401 com `WWW-Authenticate: Bearer`;
    - com o header, repassa-o à API em cada chamada.
  - `GET /mcp` e `DELETE /mcp`: 405;
  - `GET /healthz`: 200.
- **Variáveis:** `API_BASE_URL` (padrão `http://localhost:8080`) e `PORT` (padrão 3100).
- **Ferramentas** (nomes e descrições em inglês, para a LLM):

| Ferramenta | Entrada | Faz |
|---|---|---|
| `get_me` | | o usuário do token |
| `list_teams` | | equipes e o papel do usuário em cada uma |
| `list_boards` | `teamId` | quadros da equipe |
| `get_board` | `boardId` | status (id, nome, categoria), etiquetas e membros da equipe (para atribuir) |
| `search_tasks` | `boardId`, `text?`, `statusIds?`, `assignee?` (`me`, `none` ou id), `priorities?`, `labelIds?`, `dueBy?`, `limit?` (padrão 50, máximo 200) | tarefas resumidas |
| `get_task` | `taskId` | tarefa com subtarefas e os últimos 20 comentários |
| `create_task` | `boardId`, `title`, `description?`, `statusId?`, `priority?`, `assigneeId?`, `dueDate?`, `labelIds?`, `parentId?` | cria |
| `update_task` | `taskId`, os campos a mudar (`null` limpa `description`, `assigneeId` e `dueDate`) e `version?` | sem `version`, lê a atual logo antes do PATCH. **Num 409, não repete:** devolve `isError` com os valores atuais da tarefa, para a LLM decidir |
| `move_task` | `taskId`, `statusId`, `position?` (`top` ou `bottom`, padrão `bottom`) | move. `top` usa a primeira tarefa do status como `beforeTaskId` |

- Leituras com `readOnlyHint`. Erros da API voltam como resultado `isError`, com o `code` e o `detail` do ProblemDetail.
- **O token nunca aparece em log.**
- **Entrega:**
  - `mcp/Dockerfile` (Node sem root, `HEALTHCHECK`);
  - serviço `mcp` no `deploy/compose.prod.yml`;
  - `MCP_UPSTREAM` no `web`;
  - `mcp/README.md`.

**Frontend [A]:**
- **Proxy de `/mcp`:**
  - no `vite.config.ts`, para `VITE_MCP_URL`, com padrão `http://localhost:3100`;
  - no `nginx.conf`, para `${MCP_UPSTREAM}`, com padrão `http://mcp:3100`, e `NGINX_ENVSUBST_FILTER` incluindo a variável. Sem buffering, como no SSE.
- **Tela "Conectar uma IA"** (`/settings/access-tokens`), com link no menu do usuário:
  - **lista:** nome, prefixo, criado em, último uso ("nunca" quando vazio), expira em e o botão **Revogar** (com confirmação);
  - **criar:** nome e expiração (30, 90 ou 365 dias, ou "não expira"; o padrão é 90);
  - **o token criado aparece uma vez,** com o botão copiar e o aviso "não será mostrado de novo", mais as instruções prontas com a URL da origem atual:
    - Claude Code: `claude mcp add --transport http opendashboard <origem>/mcp --header "Authorization: Bearer <token>"`;
    - JSON genérico (`mcpServers` com `url` e `headers`) para Cursor e VS Code.
  - estados de carregando, vazio e erro;
  - i18n pt-BR e en;
  - tipos gerados do contrato.

**QA [L]:**
- Revisão, com prioridade para:
  - o escopo do token;
  - a sessão ignorada com Bearer;
  - o token fora dos logs;
  - o CSRF intacto para o navegador.
- **E2E:**
  - criar o token pela tela;
  - com o cliente do SDK MCP contra `/mcp`: `list_teams` → `create_task` → `move_task` → `update_task`;
  - conferir no quadro que a tarefa mudou e que o histórico mostra o usuário;
  - revogar e ver 401.

### Decisões da revisão da equipe (08/12/2026)
Estas decisões valem sobre o texto acima quando os dois divergirem.

**Backend [C]:**
- **Cadeia própria para token:** um `SecurityFilterChain` com `@Order` antes da atual e `securityMatcher` pelo header `Authorization: Bearer odp_…`, em qualquer rota.
  - Configuração da cadeia:
    - `STATELESS`;
    - só `RequestAttributeSecurityContextRepository`;
    - request cache e CSRF desligados.
  - **Escopo:** `authorizeHttpRequests` com método e caminho exatos (PathPattern) e `denyAll` no resto, que responde `403 auth.token_scope`. Isso inclui logout, dev-login, SSE e gestão de tokens.
  - Testes com HEAD, OPTIONS e barra final.
- **O token ganha sempre:** token inválido, expirado ou revogado responde `401 auth.invalid_token`, mesmo com cookie válido.
  - Nenhum `Set-Cookie` em nenhuma resposta dessa cadeia, nem nos erros (nem `XSRF-TOKEN`, nem `JSESSIONID`).
  - Um header com mais de um `Authorization` também responde 401.
- **Principal:** o UUID do dono (o `CurrentUserResolver` já aceita) e uma autoridade exclusiva `ACCESS_TOKEN`.
- **Ganchos (bloqueante):** `POST /api/boards/{id}/tasks` com token e `hooks` preenchido responde `403 auth.token_scope`, e a tarefa não é criada. Tem teste de regressão.
- **Token ativo:** não revogado e não expirado, conferido no banco **a cada request**, sem cache. A revogação vale na hora.
- **Detalhes da emissão:**
  - a criação é serializada por usuário, para o limite de 20 valer;
  - `lastUsedAt` é atualizado de forma condicional;
  - a resposta da criação leva `Cache-Control: no-store`.
- **OpenAPI:** `bearerAuth` aparece como alternativa só nas operações do escopo. As escritas do navegador continuam com sessão e CSRF.
- **Testes a mais:**
  - cookie do usuário A com o token de B (vale B);
  - CSRF continua obrigatório sem token.
- **E2E:** o `e2e` cleanup apaga os `personal_access_tokens` dos usuários de teste.

**Serviço MCP [M]:**
- **Contrato de erro:**
  - `POST /mcp` sem `Authorization: Bearer odp_…`: HTTP 401;
  - token revogado ou inválido: HTTP 200 com o resultado `isError` e o código `auth.invalid_token`. O MCP só confere o prefixo e não chama a API à toa.
- **Erros da API:**
  - um 429 vira `isError` com `retryAfter`;
  - um 409 no `update_task` vira `isError` com a tarefa atual.
- `search_tasks` aplica o `limit` no próprio MCP, já que a API não pagina.

**Frontend [A]:**
- `frontend/Dockerfile`:
  - `ENV MCP_UPSTREAM=http://mcp:3100`;
  - `NGINX_ENVSUBST_FILTER=^(API_UPSTREAM|MCP_UPSTREAM)$`.
- `location = /mcp` no nginx. O `mcp` sempre sobe no compose, porque sem ele o nginx não inicia.
- O token recém-criado fica só em estado local efêmero, nunca no cache do TanStack Query.
- Os snippets ficam fora de texto literal no JSX (regra do i18n), num `<pre>` com rolagem própria.

**QA [L]:**
- O E2E fica em `e2e/tests/mcp.spec.ts`, com `@modelcontextprotocol/sdk` no `e2e/package.json` e o MCP em `:3100` nos pré-requisitos.
- A sequência é:
  1. dev-login;
  2. criar o token pela tela, lendo o campo e não a área de transferência;
  3. `list_teams` → `get_board` → `create_task` → `move_task(top)` → `update_task`;
  4. conferir o quadro e o histórico com o nome do usuário;
  5. conferir que o token de outra equipe recebe 404 em `get_task`;
  6. revogar pela tela e conferir o erro.

---

## Fase 8: Tempo gasto e relatórios de tempo

Cada pessoa registra o tempo que gastou em uma tarefa, como no *worklog* do Jira. Os relatórios somam por equipe, por pessoa e por tarefa. Os outros relatórios (tarefas paradas, entregas por semana, carga) ficam para uma fase seguinte, na mesma tela.

Critérios: seção 14.

### Fase 8: contrato e regras (definido pelo coordenador)

**Registro de tempo** (`time_entries`, migration V10): `id`, `task_id` (`ON DELETE CASCADE`), `user_id`, `minutes`, `worked_on` (data, sem hora), `note` (opcional), `version`, `created_at`, `updated_at`.

| Método e rota | Resposta |
|---|---|
| `GET /api/tasks/{taskId}/time-entries` | 200 `TaskTime {entries: TimeEntry[], ownMinutes, subtaskMinutes, totalMinutes}` |
| `POST /api/tasks/{taskId}/time-entries {minutes, workedOn, note?}` | 201 `TimeEntry`. O autor é sempre quem está logado |
| `PATCH /api/time-entries/{timeEntryId} {minutes?, workedOn?, note?, version}` | 200 `TimeEntry`; 409 em conflito de versão |
| `DELETE /api/time-entries/{timeEntryId}` | 204 |
| `GET /api/teams/{teamId}/reports/time?from&to&userId?&boardId?` | 200 `TimeReport` |

- `TimeEntry {id, taskId, user {id, name, avatarUrl}, minutes, workedOn, note, createdAt, updatedAt, version}`. `entries` só tem os registros da própria tarefa, do `workedOn` mais novo para o mais antigo (empate: o criado por último primeiro). `subtaskMinutes` soma as subtarefas.
- `Task` (só o detalhe, não o `TaskSummary`) ganha `timeSpentMinutes`, que é igual ao `totalMinutes`.
- **Validação:** `minutes` inteiro de 1 a 1440; `note` com até 500 caracteres (vazio ou só espaços vira `null`); `workedOn` de 2000-01-01 até **amanhã em UTC** (por causa dos fusos), senão 400 `time_entry.invalid_date`. No máximo 1000 registros por tarefa: 409 `time_entry.limit_reached`.
- **Permissões:** todo membro da equipe vê os registros da tarefa e registra o próprio tempo. Editar é só para o autor. Apagar é para o autor, OWNER ou ADMIN. Sem permissão: 403. Outra equipe ou inexistente: 404. Quem saiu da equipe não mexe mais, mas os registros dele continuam contando.
- Registrar tempo **não** muda `task.version` nem `task.updatedAt`, e **não** dispara hooks de e-mail.
- **Histórico:** campo `time_entry`, com `old` e `new` `{id, userId, userName, minutes, workedOn}` ou `null` (`null` no `old` = registrado; `null` no `new` = removido).
- **Tempo real:** evento `TimeEntryChanged` → `task.time_changed`, com `{taskId, parentId, actorId}`.
- **Token pessoal (MCP):** entram no escopo `GET` e `POST /api/tasks/{taskId}/time-entries`. Editar, apagar e o relatório ficam de fora.

**Relatório:** `TimeReport {from, to, scope, teamMinutes, selectedMinutes, byUser[], byTask[]}`.
- `from` e `to` são datas obrigatórias e inclusivas, com `from <= to` e no máximo 366 dias. Senão, 400 `report.invalid_period`.
- `boardId` precisa ser de um quadro da equipe, senão 404.
- `byUser`: `{user {id, name, avatarUrl}, active, minutes, taskCount}`, do maior tempo para o menor. `active` é `false` para quem saiu da equipe.
- `byTask`: uma linha por **tarefa e pessoa**: `{taskId, taskNumber, taskTitle, parentNumber, boardId, boardName, user, minutes, lastWorkedOn}`, do maior tempo para o menor. Cada registro conta uma vez, na tarefa em que foi feito. A subtarefa tem linha própria.
- `teamMinutes` é o total da equipe no período (respeita `boardId`, ignora `userId`). `selectedMinutes` é a soma das linhas devolvidas.
- **Quem vê o quê:** para OWNER e ADMIN, `scope` é `TEAM` e vêm todas as pessoas, filtráveis por `userId`. Para MEMBER, `scope` é `SELF`: `byUser` e `byTask` só têm as linhas dele, e um `userId` de outra pessoa dá 403 `report.forbidden_user`. O `teamMinutes` todos veem.
- Filtrar por `userId` de quem não tem registro devolve listas vazias, sem revelar se a pessoa existe.

**Front:**
- **Tarefa:** seção "Tempo gasto" no painel e na tela cheia, entre subtarefas e anexos: total, formulário (duração, dia, observação) e lista. Ao excluir uma tarefa com tempo, o aviso diz quanto será perdido.
- **Duração:** aceita `1h 30m`, `1h30`, `90m`, `1,5h`, `1.5h` e `1:30`. Um número sem unidade é recusado com uma dica, porque é ambíguo. Há atalhos de 15m, 30m, 1h e 2h.
- **Relatórios:** rota `/teams/:teamId/reports`, com item no menu lateral. Filtros (período, pessoa, quadro) na URL. Total da equipe, por pessoa, por tarefa e "Baixar planilha" (CSV).

**MCP:** ferramenta `log_time`, e `get_task` passa a trazer o tempo gasto.

---

## Fase 9: Relatórios de andamento

Segunda aba da tela de Relatórios. Responde: o que precisa de atenção, estamos entregando, onde trava e se a carga está equilibrada. Tudo sai do histórico que já existe, então vale também para o passado.

Critérios: seção 15.

### Fase 9: contrato e regras (definido pelo coordenador)

**Status "Conta como entrega"** (migration V11): `board_statuses.counts_as_delivery BOOLEAN NOT NULL DEFAULT TRUE`.
- `Status` ganha `countsAsDelivery`. `POST /api/boards/{boardId}/statuses` e `PATCH /api/statuses/{statusId}` aceitam o campo, opcional (no POST o padrão é `true`; no PATCH, ausente mantém).
- Só faz diferença em status finalizado (`category = DONE`). Serve para separar "Concluído" de "Cancelado": os dois encerram a tarefa, mas só o primeiro é entrega.

**Definições** (calculadas com as regras atuais do quadro, inclusive para o passado):
- **Finalizado:** status com `category = DONE`. **Não iniciado:** `category = TODO` ou a primeira coluna do quadro. **Iniciado:** qualquer outro.
- **Linha do tempo da tarefa:** começa em `created_at` no status inicial (o `old_value` da primeira mudança de status; sem mudanças, o status atual) e segue o histórico de `status`. Um status que já foi apagado não é finalizado nem não iniciado.
- **Entregue:** a tarefa **está agora** num status finalizado que conta como entrega. A data da entrega é o começo da última sequência seguida de status finalizados. Tarefa reaberta deixa de contar até ser finalizada de novo.
- **Início:** a primeira entrada num status iniciado. **Tempo até concluir:** do início à entrega. Tarefa que nunca passou por um status iniciado (criada já pronta, por exemplo) conta como entrega, mas não entra no tempo.
- **Reabertura:** cada saída de finalizado para não finalizado no período.
- **Última atividade:** o mais novo entre `created_at`, o histórico (inclui tempo e anexos) e os comentários.
- **Parada:** iniciada, não finalizada e sem atividade há `staleDays` dias ou mais. **Atrasada:** prazo antes de hoje e não finalizada. **Sem responsável:** não finalizada e sem responsável.
- Subtarefa conta como tarefa, como nos cards do quadro.

**`GET /api/teams/{teamId}/reports/progress?from&to&tz&boardId?&userId?&staleDays?`** → 200 `ProgressReport`
- `from`, `to`: como no relatório de tempo (400 `report.invalid_period`). `tz`: fuso IANA (ausente = `UTC`; inválido = 400 `report.invalid_timezone`). Dias, semanas e "hoje" seguem o `tz`. `staleDays`: 1 a 90, padrão 7.
- `boardId` fora da equipe: 404. `userId` filtra **tudo** pelo responsável atual. MEMBER com `userId` de outra pessoa: 403 `report.forbidden_user`.

```
ProgressReport {
  from, to, scope,                       // TEAM | SELF, como no relatório de tempo
  attention { staleDays, taskCount,      // taskCount: tarefas distintas nas três listas
    stale     { count, tasks: AttentionTask[] },     // da mais parada para a menos
    overdue   { count, tasks: AttentionTask[] },     // do prazo mais antigo para o mais novo
    unassigned{ count, tasks: AttentionTask[] } },   // da mais antiga para a mais nova
  deliveries { created, delivered, reopened, openNow,
    weeks: [{ weekStart, created, delivered }] },    // segundas-feiras; todas as semanas do período, inclusive zeradas
  cycle { measuredCount, medianHours, p85Hours,      // null se measuredCount = 0
    statuses: [{ boardId, boardName, statusId, statusName, medianHours, taskCount }] },
  workload [{ user {id,name,avatarUrl}, active, notStarted, inProgress, overdue, stale, delivered }]
}
AttentionTask { taskId, taskNumber, taskTitle, parentNumber, boardId, boardName, statusName,
                assignee {id,name,avatarUrl} | null, dueDate | null, lastActivityAt }
```
- `attention` e `openNow` são o retrato de agora e ignoram `from`/`to`. Cada lista traz no máximo 100 tarefas; `count` é o total.
- `weeks[].created` e `delivered` só contam dias dentro de `from..to`, e a soma bate com os totais.
- `cycle`: tarefas entregues no período. `cycle.statuses`: para cada status não finalizado, a mediana do tempo total (até agora) que cada tarefa passou nele, entre as tarefas que estiveram nele em algum momento do período; na ordem das colunas.
- `workload`: membros atuais, mais ex-membros com tarefa aberta ou entrega no período, em ordem alfabética. Para MEMBER, só a própria linha (`scope: SELF`). As listas de atenção e as entregas da equipe todos veem, porque já estão no quadro.
- O token pessoal (MCP) não acessa.

**Front:** a tela de Relatórios passa a ter duas abas, **Andamento** (padrão) e **Tempo gasto** (`?tab=time`), com os mesmos filtros. Nas configurações do quadro, um status Finalizado ganha a opção "Conta como entrega". Períodos com mais de 26 semanas aparecem no gráfico em blocos de 4 semanas.

---

## Fase 10: Início como painel

A página da equipe (`/teams/:teamId`) deixa de ser só a lista de quadros e vira o painel do dia: minhas tarefas, números da equipe, o que aconteceu e o andamento de cada quadro. No quadro: "Minhas tarefas", etiqueta de prioridade só quando não for Média, e tarefas prontas antigas recolhidas.

Critérios: seção 16.

### Fase 10: contrato e regras (definido pelo coordenador)

**`GET /api/teams/{teamId}/home`** → 200 `TeamHome`. Qualquer membro; outra equipe: 404. O token pessoal (MCP) não acessa.

```
TeamHome {
  myTasks { count, tasks: MyTask[] },    // responsável = quem pede, em status não finalizado; no máximo 100
  boards: [HomeBoard],                   // todos os quadros, do mexido por último para o mais parado
  activity: [HomeActivity]               // as 30 mais novas
}
MyTask { taskId, taskNumber, taskTitle, parentNumber | null, boardId, boardName, statusId, statusName,
         started, priority, dueDate | null, finishStatusId | null }
HomeBoard { boardId, name, notStarted, inProgress, finished, lastActivityAt }
HomeActivity { id, kind, actor {id,name,avatarUrl}, at, taskId, taskNumber, taskTitle, boardId, boardName,
               field | null, oldValue | null, newValue | null }
```
- `started`: pelas definições da Fase 9 (não finalizado e fora da primeira coluna e de `TODO`).
- `myTasks.tasks`: por prazo (sem prazo por último), depois iniciadas antes das não iniciadas, depois prioridade (urgente primeiro), depois `number`.
- `finishStatusId`: para onde vai ao concluir: o primeiro status finalizado que conta como entrega, na ordem das colunas; não havendo, o primeiro finalizado; não havendo, `null`.
- `lastActivityAt`: o mais novo entre a criação do quadro, a criação das tarefas, o histórico e os comentários.
- `activity`: `kind` é `HISTORY` ou `COMMENT`. Do histórico entram só `created`, `status`, `assignee`, `dueDate` e `attachment`; `field`, `oldValue` e `newValue` têm o mesmo formato de `HistoryEntry`. Em `COMMENT`, os três são `null` (o texto não vai). Tempo registrado **não** entra, para não expor as horas de cada um.
- Os números da equipe vêm do relatório de andamento que já existe (`/reports/progress`, da segunda-feira até hoje).

**Front:** ver a seção 16 dos critérios.

### Fase 10.1: Minhas tarefas

`TeamHome` ganha `unassignedTasks { count, tasks: MyTask[] ≤100 }`: todas as tarefas abertas (status não finalizado) da equipe **sem responsável**, de qualquer criador. Mesma forma, ordem e limite de `myTasks`, e as mesmas regras de acesso. `myTasks` não muda. Nenhuma tarefa aparece nas duas listas.

Na tela, dentro do mesmo bloco "Minhas tarefas":
- **Filtros** no topo, um por vez, com a quantidade: Minhas, Atrasadas, Em andamento, A fazer, Sem responsável. Os quatro primeiros contam só as tarefas atribuídas a mim. Atrasada é prazo anterior a hoje; Em andamento e A fazer vêm de `started`, com ou sem prazo. Um filtro sem tarefas não aparece; Minhas aparece sempre que houver outro. Se o filtro escolhido esvaziar, volta para Minhas.
- **Grupos** como hoje (Atrasadas, Hoje, Próximos 7 dias, Em andamento, A fazer), com a quantidade ao lado do nome. Mostra até 20 tarefas antes de "Ver mais".
- **Linha**: círculo de finalizar, número e título; abaixo, o status atual, o prazo e a prioridade (exceto Média). O nome do quadro só aparece se as tarefas listadas forem de mais de um quadro. O prazo aparece em qualquer grupo.
- **Sem responsável**: as `unassignedTasks`, sem grupos nem círculo de finalizar, com o botão "Atribuir a mim" em cada uma, que a leva para Minhas.
