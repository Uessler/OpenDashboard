# E2E (Playwright)

Testes ponta a ponta do OpenDashboard. Rodam contra o front em `http://localhost:5173`
(mude com `E2E_BASE_URL`) e fazem login pelo dev-login (`POST /api/dev/login`), que só
existe nos perfis `dev` e `test` do backend.

```bash
# na raiz
docker compose up -d
cd backend && ./gradlew bootRun --args='--spring.profiles.active=dev'
cd frontend && pnpm dev

# aqui
pnpm install
pnpm install:browsers   # uma vez por máquina
pnpm typecheck
pnpm test
```

## Dados de teste

Cada teste cria usuários novos com e-mail `e2e-*@e2e.opendashboard.test`. Eles ficam no
banco de dev. Para limpar:

```sql
DELETE FROM users WHERE email LIKE '%@e2e.opendashboard.test';
```

(Ajuste o nome da tabela e as dependências conforme as migrations das próximas fases.)
