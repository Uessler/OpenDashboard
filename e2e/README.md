# E2E (Playwright)

Testes ponta a ponta do OpenDashboard. Rodam contra o front em `http://localhost:5173`
(mude com `E2E_BASE_URL`; o Mailpit é lido em `http://localhost:8025`, mude com `E2E_MAILPIT_URL`) e fazem login pelo dev-login (`POST /api/dev/login`), que só
existe nos perfis `dev` e `test` do backend.

```bash
# na raiz
docker compose up -d
cd backend && ./gradlew bootRun --args='--spring.profiles.active=dev'
cd frontend && pnpm dev
cd mcp && pnpm install && pnpm dev   # serviço MCP :3100 (fase 7); o Vite faz proxy de /mcp

# aqui
pnpm install
pnpm install:browsers   # uma vez por máquina
pnpm typecheck
pnpm test
```

Não rode duas suítes ao mesmo tempo no mesmo diretório: o Playwright limpa `test-results/`
no início, e uma execução apaga os traces e anexos da outra (aparece como `ENOENT ... .trace`
ou `file data stream has unexpected number of bytes`). Se precisar, use `--output=<outra pasta>`.

O `mcp.spec.ts` (fase 7) usa o cliente do `@modelcontextprotocol/sdk` contra `<E2E_BASE_URL>/mcp`,
pela mesma origem do navegador. Sem o serviço `mcp/` em `:3100` (ou `VITE_MCP_URL` no Vite),
ele falha no primeiro `POST /mcp`. O token é criado pela tela "Conectar uma IA" e lido do campo
exibido, sem usar a área de transferência.

## Dados de teste

Cada teste cria usuários novos com e-mail `e2e-*@e2e.opendashboard.test`. Eles ficam no
banco de dev. Para limpar:

```bash
# na raiz; ajuste as tabelas conforme as migrations novas
echo "docker compose exec -T postgres psql -U opendashboard -d opendashboard -v ON_ERROR_STOP=1 < e2e/cleanup.sql" | newgrp docker
```

Os anexos ficam no disco do backend (`backend/data/attachments` por padrão) e o SQL não
passa pelo listener que apaga os arquivos. Antes do `cleanup.sql`, apague as pastas das
tarefas de teste:

```bash
# na raiz
echo "docker compose exec -T postgres psql -U opendashboard -d opendashboard -At < e2e/cleanup-attachments.sql" | newgrp docker \
  | grep -E '^tasks/[0-9a-f-]{36}$' | sed 's|^|backend/data/attachments/|' | xargs -r rm -rf
```

O `cleanup.sql` apaga as equipes criadas pelos testes (nome começando com `E2E `), os tokens
pessoais e os usuários `*@e2e.opendashboard.test`. Os e-mails de convite são apagados do Mailpit pelo
próprio teste (`afterAll`).

O `task-details.spec.ts` (Fase 3) confere também se os arquivos saem do disco ao excluir
tarefa, tarefa pai e quadro. Essa checagem só roda se a pasta de anexos existir na mesma
máquina: `E2E_ATTACHMENTS_DIR` (padrão `../backend/data/attachments`).
