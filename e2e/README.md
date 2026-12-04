# E2E (Playwright)

Testes ponta a ponta do OpenDashboard. Rodam contra o front em `http://localhost:5173`
(mude com `E2E_BASE_URL`; o Mailpit é lido em `http://localhost:8025`, mude com `E2E_MAILPIT_URL`) e fazem login pelo dev-login (`POST /api/dev/login`), que só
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

```bash
# na raiz; ajuste as tabelas conforme as migrations novas
echo "docker compose exec -T postgres psql -U opendashboard -d opendashboard -v ON_ERROR_STOP=1 < e2e/cleanup.sql" | newgrp docker
```

O `cleanup.sql` apaga as equipes criadas pelos testes (nome começando com `E2E `) e os
usuários `*@e2e.opendashboard.test`. Os e-mails de convite são apagados do Mailpit pelo
próprio teste (`afterAll`).
