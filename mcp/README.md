# OpenDashboard MCP

Um serviço pequeno que deixa LLMs (Claude Code, Codex, Cursor, VS Code e outros clientes MCP) consultarem e alterarem tarefas do OpenDashboard em nome de um usuário. A decisão está no [ADR 0008](../docs/adr/0008-acesso-de-llms-por-mcp-com-tokens-pessoais.md).

```
cliente MCP ──Bearer odp_…──▶ web (nginx) /mcp ──▶ mcp (este serviço) ──Bearer odp_…──▶ api /api/**
```

- **Transporte:** Streamable HTTP em modo *stateless*, com respostas JSON. Cada `POST /mcp` é independente.
- **Nada fica guardado aqui:** o serviço repassa o token de quem chama para a API a cada chamada. Toda permissão é da API:
  - escopo do token;
  - isolamento entre equipes;
  - papéis;
  - `version`.
- O que a LLM faz aparece no histórico como feito pelo próprio usuário.

## Como conectar uma LLM

1. No OpenDashboard, abra o menu do usuário → **Conectar uma IA**, crie um token e copie-o. Ele aparece uma vez só.
2. Cadastre o servidor no cliente:
   - **Claude Code:**
     ```bash
     claude mcp add --transport http opendashboard https://<APP_DOMAIN>/mcp --header "Authorization: Bearer <token>"
     ```
   - **Cursor, VS Code e outros** (`mcpServers`):
     ```json
     { "mcpServers": { "opendashboard": { "url": "https://<APP_DOMAIN>/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
     ```
3. Peça, por exemplo: "liste as tarefas em andamento do quadro Roadmap" ou "crie uma tarefa 'Revisar contrato' para mim com prazo sexta e mova para Em andamento".

Os conectores web do claude.ai e do ChatGPT exigem OAuth, que ainda não existe (veja o ADR).

## Ferramentas

| Ferramenta | Faz | Requests à API |
|---|---|---|
| `get_me` | o usuário do token | 1 |
| `list_teams` | equipes e o papel do usuário | 1 |
| `list_boards` | quadros de uma equipe | 1 |
| `get_board` | status em ordem, etiquetas e membros (para atribuir) | 2 |
| `search_tasks` | busca por texto, status, responsável (`me`, `none` ou id), prioridade, etiqueta e prazo. `limit` padrão de 50 e máximo de 200 | 2 |
| `get_task` | tarefa com descrição, tempo gasto, subtarefas e os últimos 20 comentários | 4 |
| `create_task` | cria. A prioridade padrão é `MEDIUM`, e o serviço nunca envia hooks | 2 |
| `update_task` | muda só os campos enviados, e `null` limpa. Num conflito de versão, **não repete**: devolve a tarefa atual | 2 a 4 |
| `move_task` | move para um status, no fim (padrão) ou no topo (`position: "top"`) | 2 a 4 |
| `log_time` | registra tempo gasto em uma tarefa, em nome do usuário. Cada chamada cria um registro novo; editar e apagar, só pelo site | 2 |

**Limite de uso:** a API aceita 300 requests por minuto por token. Pela tabela, isso dá umas 75 ações por minuto no pior caso.

**Erros:**
- **Sem `Authorization: Bearer odp_…`:** `POST /mcp` responde HTTP 401, com `WWW-Authenticate: Bearer`.
- **Erros da API, incluindo token revogado:** voltam como resultado da ferramenta com `isError: true`, e o texto traz `{"error": {"status", "code", "message"}}`. O 429 traz também `retryAfterSeconds`.

## Desenvolvimento

```bash
pnpm install
pnpm dev          # :3100, API em API_BASE_URL (padrão http://localhost:8080)
pnpm test         # Vitest, com a API simulada
pnpm typecheck
pnpm build        # dist/
pnpm gen:api      # regenera src/api/schema.d.ts a partir de backend/src/main/resources/openapi.json
```

**Em dev,** o Vite repassa `/mcp` para `:3100`. Para testar sem o front, use `http://localhost:3100/mcp` direto, com um token criado pela tela.

**Variáveis de ambiente:**
- `PORT` (padrão 3100);
- `API_BASE_URL` (padrão `http://localhost:8080`; no compose, `http://api:8080`).

**Logs:** um JSON por request, só com o método, o caminho, o status e a duração. **O token e os corpos nunca são logados.**
