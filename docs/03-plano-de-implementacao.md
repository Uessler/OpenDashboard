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
- `GET /api/boards/{id}/tasks` com filtros: `status`, `assignee`, `priority`, `label`, `dueBefore` e `q`.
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
