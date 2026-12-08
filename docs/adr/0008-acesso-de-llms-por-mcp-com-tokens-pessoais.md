# ADR 0008: Acesso de LLMs por MCP, com tokens pessoais

**Status:** aceito (08/12/2026)

## Contexto
O usuário quer que LLMs (Claude, Codex, Cursor e outros clientes MCP) consultem e alterem tarefas do OpenDashboard em nome dele, como o Teamwork Graph e o MCP remoto da Atlassian fazem com o Jira.

Hoje a API só aceita a sessão do navegador: cookie HttpOnly e CSRF (ADR 0002). Um cliente MCP roda fora do navegador e não tem como fazer o login do Google nem guardar esse cookie.

## Decisão

### Um serviço pequeno ao lado da API: o OpenDashboard MCP (`mcp/`)
- TypeScript, Node 26 e o SDK oficial `@modelcontextprotocol/sdk`, com o transporte **Streamable HTTP** em modo *stateless*. Cada `POST /mcp` é independente: não existe sessão MCP.
- **O serviço não guarda dados nem segredos.** Ele recebe `Authorization: Bearer odp_…` do cliente MCP e repassa esse header à API a cada chamada. Toda permissão continua sendo da API: isolamento entre equipes, papéis e versão.
- Ele fala com a API pela rede interna (`API_BASE_URL`, `http://api:8080` no compose), com um cliente tipado gerado do `openapi.json` (openapi-typescript e openapi-fetch, como o front, ADR 0005).
- **Mesma origem:** o nginx do `web` repassa `/mcp` para o serviço (`MCP_UPSTREAM`), e o proxy do Vite faz o mesmo em dev. A URL que o usuário cadastra na LLM é `https://<APP_DOMAIN>/mcp`.

### Tokens pessoais de acesso (PAT), no módulo `identity`
- **Formato:** `odp_` mais 32 bytes aleatórios em base64url, sem padding.
  - O banco guarda só o `SHA-256` do token, um prefixo curto para exibição, o nome, a data de criação, o último uso, a expiração opcional e a revogação.
  - O token completo aparece **uma única vez**, na resposta de criação.
- **Gestão:** só com a sessão do navegador. Com um token, essas rotas respondem 403. Um token nunca cria nem revoga tokens.
  - `GET /api/me/access-tokens`;
  - `POST /api/me/access-tokens`;
  - `DELETE /api/me/access-tokens/{id}`.
- **Autenticação:**
  - Um request com `Authorization: Bearer odp_…` é autenticado só pelo token, como o usuário dono dele. **A sessão do cookie é ignorada nesse request.**
  - O contexto de segurança fica só no request: não cria sessão nem devolve `Set-Cookie`.
  - Token inválido, expirado ou revogado responde 401.
  - Como não usa cookie, o request com token não exige CSRF.
- **Escopo fixo (lista de permissão):** com token, só passam as rotas de que o MCP precisa. Todas as outras respondem 403 `auth.token_scope`.
  - **Pode:** ler o usuário, as equipes, os membros, os quadros, os status, as etiquetas, as tarefas, as subtarefas e os comentários, além de **criar, editar e mover tarefas**.
  - **Não pode:**
    - apagar nada;
    - administrar equipe, quadro, membros, convites ou hooks;
    - mexer em anexos ou tokens;
    - abrir o SSE.
- **Limite:** 300 requests por minuto por token, em memória, o que vale para uma instância só (ADR 0003). Acima disso, 429.
- **Autoria:** o que é feito com token aparece no histórico **como feito pelo próprio usuário**, sem marca de "via MCP". Essa foi a decisão do usuário.

## Consequências
- Funciona com qualquer cliente MCP que aceite um header fixo: Claude Code, Codex, Cursor e VS Code.
- **Os conectores web (claude.ai e ChatGPT) exigem OAuth 2.1** com registro dinâmico de cliente. Isso fica para uma fase futura. Pela arquitetura, o servidor OAuth entraria na API, emitindo tokens com o mesmo escopo, e o serviço MCP continuaria igual.
- Um token vazado age como o usuário dentro do escopo, até ser revogado ou expirar. Por isso a criação sugere expiração, e a tela mostra o último uso.
- A URL `/mcp` precisa de um endereço estável. Com o Quick Tunnel da Cloudflare, ela muda a cada reinício do túnel.
