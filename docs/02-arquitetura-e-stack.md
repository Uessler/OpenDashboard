# OpenDashboard: Arquitetura e stack

## Stack

| Camada | Escolha | Por quê |
|---|---|---|
| Linguagem / framework backend | Java 25 (LTS) e Spring Boot 4 | Versões estáveis e com suporte longo |
| Modularização | **Spring Modulith** + hexagonal dentro de cada módulo | Verifica as fronteiras entre módulos e traz eventos persistentes (faz o papel do outbox) |
| Autenticação | Spring Security `oauth2Login` (Google) e sessão em cookie HttpOnly (BFF) | O React nunca manipula token |
| Sessão | Spring Session JDBC | A sessão sobrevive a restart e a mais de uma instância |
| Banco | PostgreSQL 17, com o schema versionado por Flyway | |
| E-mail | Spring Mail (SMTP) e templates Thymeleaf com i18n | Em dev, o Mailpit captura tudo sem enviar |
| Arquivos (anexos) | Port `FileStorage`, com disco local em dev e S3 compatível em produção | O provedor só é escolhido no deploy |
| Tempo real | **SSE** (Server-Sent Events) | Sem infra extra. Detalhes abaixo |
| Contrato da API | springdoc (gera o OpenAPI) e openapi-typescript (gera os tipos do front) | Front e back não saem de sincronia |
| Testes backend | JUnit 5, Testcontainers, ArchUnit e o `verify()` do Modulith | |
| Frontend | React, TypeScript e Vite | |
| Dados no front | TanStack Query | Cache e invalidação, que é o que o SSE dispara |
| Rotas | React Router | |
| UI | Tailwind e shadcn/ui | Visual limpo, e os componentes ficam no próprio código |
| Arrastar e soltar | dnd-kit | |
| i18n front | react-i18next (pt-BR e en) | |
| Testes front | Vitest, Testing Library e Playwright | |
| Ambiente local | Docker Compose (postgres e mailpit) | |

### Tempo real com SSE (custo)
- O cliente abre `GET /api/boards/{id}/events`. O backend publica "tarefa X mudou" **depois do commit**, e o front só invalida a query no TanStack Query.
- Com uma instância só, os eventos circulam em memória e o custo é zero.
- Para escalar para várias instâncias, entra um adapter com `LISTEN/NOTIFY` do Postgres, também sem infra nova.
- SSE é mais simples que WebSocket porque a comunicação só precisa ir do servidor para o cliente, e ele usa o mesmo cookie de sessão.

### Hooks: confiabilidade
A mudança na tarefa publica o evento `TaskChanged`. O Event Publication Registry do Modulith grava esse evento **na mesma transação** da mudança. Depois, o listener assíncrono do módulo `notification` avalia os hooks e envia os e-mails. Se o envio falhar, o evento continua pendente e é reprocessado.

## Estrutura do repositório

```
OpenDashboard/
├── docs/
├── docker-compose.yml          # postgres, mailpit
├── backend/                    # Gradle (Kotlin DSL), um único módulo
├── frontend/                   # Vite
└── mcp/                        # serviço MCP para LLMs, em Node e TypeScript (ADR 0008)
```

## Backend: módulos (Modulith) × hexagonal

Os pacotes são organizados por funcionalidade. Cada módulo do Modulith tem as suas camadas hexagonais:

```
dev.opendashboard
├── identity/        # usuário, login Google, preferências (idioma)
├── team/            # equipe, membros, papéis, convites
├── board/           # quadro, status
├── task/            # tarefa, subtarefa, etiqueta, comentário, anexo, histórico
├── notification/    # entrega dos hooks e envio de e-mail (a configuração dos hooks fica em task, ADR 0007)
├── realtime/        # SSE
└── shared/          # tipos comuns (ids, Clock, erros)
```

Dentro de cada módulo:

```
task/
├── domain/                     # Java puro: entidades, value objects, regras e eventos
│   ├── Task.java
│   ├── TaskChanged.java        # evento de domínio
│   └── port/out/TaskRepository.java
├── application/                # casos de uso (@Service, @Transactional)
│   ├── port/in/MoveTaskUseCase.java
│   └── MoveTaskService.java
└── adapter/
    ├── in/web/                 # @RestController e DTOs
    └── out/persistence/        # entidades JPA, Spring Data e mapper
```

**Regras, verificadas por teste:**
1. `domain` não importa nada de Spring, Jakarta nem JPA (ArchUnit).
2. Um módulo só usa a API pública de outro módulo ou conversa por eventos (`ApplicationModules.verify()`).
3. Controllers chamam só os ports `in` e nunca um repositório diretamente.

**Pragmatismo:** consultas que só leem dados (a lista com filtros, por exemplo) podem ir do controller para uma query de leitura dedicada, sem passar pelo domínio. A hexagonal vale para as escritas e as regras.

### Ports de saída principais
| Port | Adapter dev | Adapter prod |
|---|---|---|
| `*Repository` | JPA + Postgres | JPA + Postgres |
| `NotificationSender` | SMTP → Mailpit | SMTP / provedor (a definir) |
| `FileStorage` | Disco local | S3 compatível (a definir) |
| `RealtimePublisher` | SSE em memória | SSE com Postgres NOTIFY |

## Modelo de domínio (primeira versão)

```
User(id, googleSub, email, name, avatarUrl, locale)
Team(id, name)
TeamMember(teamId, userId, role: OWNER|ADMIN|MEMBER)
Invitation(id, teamId, email, role, token, expiresAt, status)
Board(id, teamId, name)
Status(id, boardId, name, position, category: TODO|IN_PROGRESS|DONE)
Task(id, boardId, statusId, parentId?, title, description, priority,
     assigneeId?, creatorId, dueDate?, position, createdAt, updatedAt)
Label(id, boardId, name, color)          TaskLabel(taskId, labelId)
Comment(id, taskId, authorId, body, createdAt, editedAt?)
Attachment(id, taskId, uploaderId, fileName, size, contentType, storageKey)
TimeEntry(id, taskId, userId, minutes, workedOn, note)
TaskHistory(id, taskId, actorId, field, oldValue, newValue, at)
Hook(id, taskId, ownerId, trigger: STATUS_CHANGED_TO|ANY_CHANGE,
     targetStatusId?, channel: EMAIL, active)
HookRecipient(hookId, userId)            # sempre um membro da equipe
```

- `Status.category` permite saber o que é "concluído" mesmo quando o quadro renomeia os seus status.
- `position` usa fractional indexing (string), então reordenar não exige renumerar a coluna inteira.

## Frontend: estrutura

```
frontend/src/
├── app/               # router, providers (QueryClient, i18n, auth)
├── features/
│   ├── auth/
│   ├── teams/
│   ├── boards/        # kanban, lista, filtros
│   ├── tasks/         # painel da tarefa, comentários, anexos, histórico
│   └── hooks/
├── shared/
│   ├── api/           # cliente fetch e tipos gerados do OpenAPI
│   ├── ui/            # componentes shadcn
│   └── lib/
└── locales/{pt-BR,en}/
```

## Cuidados transversais
As convenções completas estão no `AGENTS.md` da raiz, e as decisões, em `docs/adr/`.
- **Isolamento entre equipes:** o `TeamAccessPolicy` é chamado em todo caso de uso. Acesso a outra equipe responde 404.
- **Dev-login:** só nos perfis `dev` e `test`, para os testes E2E e os agentes.
- **CSRF:** `CookieCsrfTokenRepository` no backend e header `X-XSRF-TOKEN` no front.
- **Mesma origem:** proxy do Vite em dev e proxy reverso em produção.
- **Concorrência:** `@Version` em todas as entidades editáveis. Conflito responde 409.
- **Erros:** ProblemDetail (RFC 9457).
- **Rate limit:** limite de convites por equipe por dia.
- **CI:** GitHub Actions em `.github/workflows/ci.yml`.

## Pendências (não bloqueiam o início)
- Hospedagem de produção e provedor de e-mail e de arquivos. Ficam isolados atrás de ports e são decididos na fase de deploy.
