# OpenDashboard: deploy

Este guia sobe o OpenDashboard em produção com Docker. A escolha de hospedagem, de provedor de e-mail e de armazenamento de arquivos ainda está em aberto. As partes que dependem dela ficam atrás de variáveis de ambiente e de ports (ADR 0004 e 0007).

## Como as peças se encaixam

```
navegador ──HTTPS──▶ proxy com TLS ──▶ web (nginx: SPA + proxy) ──▶ api (Spring Boot) ──▶ postgres
                                                                        │
                                                                        ├──▶ SMTP
                                                                        └──▶ volume de anexos
```

- **Mesma origem:** o navegador fala só com o `web`. O nginx serve a SPA e repassa `/api`, `/oauth2`, `/login/oauth2` e `/logout` para a `api`, com os headers `X-Forwarded-*`. Não existe CORS. A `api` não é publicada para fora.
- **TLS:** fica num proxy na frente do `web`, que pode ser Caddy, Traefik ou o balanceador do provedor. Esse proxy precisa:
  - repassar `X-Forwarded-Proto` e `X-Forwarded-Host`;
  - não fazer buffer de `text/event-stream` (o tempo real usa SSE, ADR 0003);
  - aceitar conexões longas, de 30 min ou mais.
- **Uma instância da API:** o tempo real circula em memória. Para rodar várias instâncias, antes é preciso o adapter `LISTEN/NOTIFY` do `RealtimePublisher` (ADR 0003), e os anexos precisam ir para um storage compartilhado.

## Imagens

| Imagem | Origem | Porta | Observações |
|---|---|---|---|
| `api` | `backend/Dockerfile` | 8080 | JRE 25, usuário sem privilégios. `HEALTHCHECK` em `/actuator/health/liveness`. Anexos em `/data/attachments` |
| `web` | `frontend/Dockerfile` | 8080 | nginx sem root. A `api` é definida por `API_UPSTREAM`. Fallback da SPA, headers de segurança e cache de assets |

A CI constrói as duas imagens a cada push, sem publicar. Escolher o registry é parte da decisão de hospedagem.

## Variáveis de ambiente da API

Com o perfil `prod` (`SPRING_PROFILES_ACTIVE=prod`), a API **não sobe** se faltar alguma variável obrigatória.

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DB_URL`, `DB_USER`, `DB_PASSWORD` | sim | Conexão JDBC com o Postgres 17 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | sim | Credenciais OAuth do Google |
| `INVITATION_TOKEN_SECRET` | sim | Chave HMAC dos convites (ADR 0006), com pelo menos 32 bytes. Gere com `openssl rand -base64 48`. **Trocar a chave invalida os convites pendentes** |
| `APP_BASE_URL` | sim | URL pública, sem barra no final. É usada nos links dos e-mails |
| `MAIL_FROM` | sim | Remetente dos e-mails |
| `SMTP_HOST`, `SMTP_PORT` | sim | Servidor SMTP |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | não | Autenticação SMTP. Liga quando o usuário estiver preenchido |
| `SMTP_STARTTLS` | não | `true` ativa e exige STARTTLS |
| `ATTACHMENTS_DIR` | não | Pasta dos anexos. Na imagem, é `/data/attachments` |
| `INVITATION_MAX_EMAIL_ATTEMPTS` | não | Tentativas de envio de cada convite (padrão 5) |
| `TZ` | não | Use `UTC`. A aplicação grava e mostra tudo em UTC |

O perfil `dev` e o dev-login **não** podem estar ativos em produção. Um teste garante que o dev-login responde 404 fora de `dev` e `test`.

## Google OAuth

No [Google Cloud Console](https://console.cloud.google.com/apis/credentials), crie uma credencial "Aplicativo da Web" com:
- **Origem JavaScript autorizada:** `APP_BASE_URL`;
- **URI de redirecionamento autorizado:** `APP_BASE_URL` + `/login/oauth2/code/google`.

O Spring monta esse redirect a partir dos headers `X-Forwarded-*` (`server.forward-headers-strategy=framework`). Se o proxy não repassar esses headers, o Google recusa o login com `redirect_uri_mismatch`.

## Exemplo com Docker Compose (uma máquina)

Os arquivos ficam em `deploy/`:

```bash
cp deploy/.env.prod.example deploy/.env.prod     # preencha; o .env.prod não vai para o git
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod up -d --build
docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod ps   # api e postgres "healthy"
```

As migrations do Flyway rodam sozinhas quando a API sobe. O schema nunca é alterado à mão.

## Saúde e logs

- **Health:**
  - `GET /actuator/health/liveness` mostra se o processo está vivo;
  - `GET /actuator/health/readiness` mostra se está pronto para tráfego, o que depende do banco;
  - o SMTP fora do ar não derruba o readiness. Os e-mails ficam na fila e são reenviados.
- **Logs:**
  - no perfil `prod`, saem em JSON (ECS), um por linha, na saída padrão;
  - toda requisição tem um `requestId`, que vem do header `X-Request-Id` ou é gerado, e é devolvido na resposta;
  - os logs não gravam e-mails, tokens nem conteúdo de comentários.

## Backup e restauração

O que precisa de backup:
1. **Postgres:** `pg_dump -Fc` diário, com retenção conforme a política da equipe. As sessões, as filas de e-mail e o histórico ficam no banco.
2. **Volume de anexos** (`/data/attachments`): copie no mesmo horário do dump. A chave de cada arquivo é `tasks/{taskId}/{attachmentId}`. Um anexo cujo arquivo sumiu responde 404 no download, sem quebrar a tarefa.
3. **Segredos:** `INVITATION_TOKEN_SECRET` e as credenciais do Google, guardados fora do servidor.

Para restaurar, a ordem é: Postgres, depois os anexos, e por fim a API, com a mesma versão de imagem ou uma mais nova.

## Retenção automática

| Dado | Regra |
|---|---|
| Entregas de e-mail concluídas (`notification_deliveries`) | apagadas depois de 30 dias |
| Publicações concluídas do Event Publication Registry | apagadas na conclusão (ou por job) |
| Convites expirados ou revogados | apagados depois de 30 dias |

## Checklist antes de subir

- [ ] `SPRING_PROFILES_ACTIVE=prod`, sem `dev` nem `test`.
- [ ] Todas as variáveis obrigatórias preenchidas, e o `deploy/.env.prod` fora do git.
- [ ] `INVITATION_TOKEN_SECRET` novo, gerado só para produção.
- [ ] Redirect do Google cadastrado com a URL pública exata.
- [ ] Proxy com TLS repassando `X-Forwarded-*`, sem buffer de SSE e com timeout de pelo menos 30 min.
- [ ] Limite de upload do proxy de pelo menos 26 MB (os anexos vão até 25 MB).
- [ ] SMTP testado: um convite enviado chega na caixa de entrada.
- [ ] Backup do Postgres e do volume de anexos agendado, e uma restauração testada.
- [ ] `readiness` em `UP` e a run da CI do commit implantado verde.

## Pendente com o usuário

- **Hospedagem:** uma VM com o compose acima, ou um PaaS de containers com Postgres gerenciado.
- **Provedor de e-mail:** qualquer SMTP com autenticação e STARTTLS.
- **Anexos:** o volume local atende uma instância. Para várias instâncias ou para não depender do disco, o caminho é um adapter de `FileStorage` para um storage de objetos (S3 ou compatível), sem mudar os casos de uso.
