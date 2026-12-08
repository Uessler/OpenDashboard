# OpenDashboard: guia para agentes

O OpenDashboard é um gerenciador de tarefas no estilo Jira/ClickUp, com equipes, quadros (kanban e lista), tarefas e hooks de notificação por e-mail. O serviço `mcp/` dá a LLMs acesso às tarefas com um token pessoal do usuário (ADR 0008).

**Leia antes de qualquer tarefa:**
1. `docs/01-criterios-de-aceite.md`: o que precisa funcionar.
2. `docs/02-arquitetura-e-stack.md`: stack, módulos e modelo de domínio.
3. `docs/03-plano-de-implementacao.md`: fases, e qual é a sua tarefa agora.
4. `docs/04-deploy.md`: como o sistema vai para produção.
5. `docs/adr/`: decisões já tomadas. **Não reabra uma decisão.** Se discordar, fale com o coordenador.

## Quem é dono do quê

| Agente | Área | Pode editar |
|---|---|---|
| **Coordenador** (Maestro) | docs, raiz, CI, contrato entre áreas e o serviço MCP | `docs/`, `AGENTS.md`, `docker-compose.yml`, `.github/`, `deploy/`, `mcp/`, arquivos da raiz |
| **Codex** (backend) | API Spring | `backend/` |
| **Antigravity** (frontend) | SPA React | `frontend/` |
| **Lince** (revisor/QA) | revisão e testes E2E | `e2e/` (não edita código de produção) |

- Precisa mudar algo fora da sua área? Peça ao dono com `maestri ask "<Agente>" "..."`.
- Precisa mudar o contrato da API? O backend é o dono e o frontend consome. Combine antes por `maestri ask`.
- Ao terminar uma tarefa: peça revisão ao Lince, incorpore o que ele apontar e reporte ao coordenador (o nome dele no Maestri está no seu papel) com `maestri ask "<coordenador>" "<resumo, arquivos, como testar>"`.
- **Nunca faça commit nem push.** O coordenador cuida disso com o usuário.
- Código, identificadores e mensagens de commit ficam em **inglês**. Docs e conversa entre agentes, em **português**. Todo texto que aparece na interface passa pelo i18n.

## Como rodar

```bash
cp .env.example .env              # preencha GOOGLE_CLIENT_ID/SECRET (opcional em dev; veja dev-login)
docker compose up -d              # postgres :5432, mailpit :1025 (SMTP) / :8025 (web)

cd backend && ./gradlew bootRun --args='--spring.profiles.active=dev'   # API :8080
cd backend && ./gradlew test      # inclui ArchUnit, Modulith verify e Testcontainers

cd frontend && pnpm install && pnpm dev    # SPA :5173 (proxy para :8080 e /mcp para :3100)
cd mcp && pnpm install && pnpm dev         # serviço MCP :3100 (veja mcp/README.md)
```

> **E-mail em dev e no E2E:** o backend importa o `.env` da raiz. Se ele tiver um SMTP real (Gmail, por exemplo), os convites e os hooks do E2E saem **de verdade** para endereços falsos, e os testes que leem o Mailpit falham. Para rodar o E2E, suba a API forçando o Mailpit (a variável de ambiente ganha do `.env`):
>
> ```bash
> SMTP_HOST=localhost SMTP_PORT=1025 SMTP_STARTTLS=false SMTP_USERNAME= SMTP_PASSWORD= \
>   ./gradlew bootRun --args='--spring.profiles.active=dev'
> ```

```bash
cd frontend && pnpm lint && pnpm test && pnpm build
cd backend && ./gradlew generateOpenApiDocs   # atualiza backend/src/main/resources/openapi.json
cd frontend && pnpm gen:api       # regenera src/shared/api/schema.d.ts a partir desse openapi.json
```

## Convenções da API (backend e frontend)

- Todas as rotas da API ficam sob `/api`. O fluxo OAuth usa as rotas padrão do Spring: `/oauth2/authorization/google`, `/login/oauth2/code/google` e `/logout`.
- **Mesma origem:** o navegador fala só com `:5173`. O proxy do Vite repassa para `:8080` as rotas `/api`, `/oauth2`, `/login/oauth2` e `/logout`, com `xfwd: true`. O backend usa `server.forward-headers-strategy=framework` para montar as URLs de redirect com a porta 5173. Não existe CORS.
- **Sessão:** cookie HttpOnly gerenciado pelo Spring Session JDBC. O front nunca guarda token.
- **CSRF:** o backend usa `CookieCsrfTokenRepository.withHttpOnlyFalse()` e o handler de SPA. O front lê o cookie `XSRF-TOKEN` e envia o header `X-XSRF-TOKEN` em toda requisição que não seja GET.
- **401:** o front manda para `/login`. **403:** o usuário está na equipe mas não tem permissão para a ação. **404:** o recurso não existe *ou é de outra equipe*, para nunca revelar que ele existe.
- **409:** conflito de versão, porque toda entidade editável tem `version` (`@Version`). O cliente manda a `version` que leu e recebe 409 se outra pessoa já tiver salvo antes.
- **Erros:** sempre `application/problem+json` (RFC 9457). Erro de validação vem com `errors: [{field, code, message}]`.
- **JSON:** campos em camelCase. Ids em UUID (v7, gerados no backend). Datas em ISO-8601 UTC (`Instant`); prazo (`dueDate`) em `LocalDate`.
- **Ordenação:** `position` é uma string de *fractional index* calculada pelo **backend**. Para mover, o cliente envia `{statusId, afterTaskId?, beforeTaskId?}`, em que `afterTaskId` é o card logo acima do destino e `beforeTaskId` o card logo abaixo.
- **Dev-login:** só nos perfis `dev` e `test`. `POST /api/dev/login {email, name}` cria a sessão sem o Google. Não existe em produção, e um teste garante isso.

## Backend (`backend/`)

- Java 25, Spring Boot 4, Gradle (Kotlin DSL) com wrapper e **um único módulo Gradle**.
- Pacote base `dev.opendashboard`. Módulos do Spring Modulith: `identity`, `team`, `board`, `task`, `notification`, `realtime` e `shared`.
- Dentro de cada módulo: `domain/` (Java puro), `application/` (casos de uso e ports `in`) e `adapter/in/web` e `adapter/out/persistence` (e outros adapters).
- **Regras verificadas por teste:**
  1. `domain` não importa `org.springframework..`, `jakarta..` nem `org.hibernate..` (ArchUnit).
  2. `ApplicationModules.of(...).verify()` passa: um módulo só usa a API pública (pacote raiz) dos outros, ou eventos.
  3. Controllers dependem só de ports `in` ou de queries de leitura, nunca de um repositório.
- **Isolamento entre equipes:** todo caso de uso recebe o usuário atual e verifica se ele é membro da equipe dona do recurso, pelo `TeamAccessPolicy` do módulo `team`. Todo endpoint novo ganha um teste "outra equipe recebe 404".
- Schema só muda por migration do Flyway (`db/migration/V{n}__descricao.sql`). Nunca altere uma migration que já foi entregue: crie uma nova.
- Eventos de domínio são publicados com o Event Publication Registry do Modulith. Os listeners usam `@ApplicationModuleListener`.
- Testes de integração usam Testcontainers (Postgres). Nada de H2.

## Frontend (`frontend/`)

- React, TypeScript (strict), Vite, pnpm.
- TanStack Query para tudo que vem do servidor. **Não copie dados do servidor para um estado global.**
- React Router. Os filtros da lista e do quadro ficam na URL (search params).
- Tailwind e shadcn/ui (os componentes ficam em `src/shared/ui`). Visual limpo: neutros, um acento, bastante espaço em branco e nada de sombras pesadas.
- dnd-kit no kanban. react-i18next com `src/locales/{pt-BR,en}`, e **nenhuma string de interface fica fixa no código**.
- Os tipos da API são **gerados** a partir do OpenAPI (`src/shared/api/schema.d.ts`, via openapi-typescript). Não escreva tipos da API à mão.
- Pastas: `src/app` (providers e rotas), `src/features/<feature>` e `src/shared/{api,ui,lib}`.
- Testes com Vitest e Testing Library. ESLint e Prettier passam limpos antes de entregar.

## Revisão (Lince)

Classifique cada achado como **bloqueante**, **importante** ou **detalhe**, sempre com `arquivo:linha`. Confira com prioridade:
- isolamento entre equipes;
- CSRF;
- dev-login desligado fora de `dev`/`test`;
- `domain` sem Spring;
- strings fixas no front;
- consistência entre o contrato OpenAPI e o uso no front;
- segredos versionados.

Os testes E2E ficam em `e2e/` (Playwright) e usam o dev-login.
