# Backend do OpenDashboard

## Executar localmente

Configure o JDK 25 e inicialize o Docker. Da raiz do OpenDashboard, copie `.env.example` para `.env` se precisar configurar o Google ou mudar os valores locais. Depois execute:

```sh
docker compose up -d
cd backend
./gradlew bootRun --args='--spring.profiles.active=dev'
```

O backend escuta na porta 8080. O navegador usa a origem da SPA e o proxy do frontend encaminha as rotas de autenticação e de API. Para habilitar o Google, preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` e configure `http://localhost:5173/login/oauth2/code/google` como URI de retorno autorizada. Em produção, configure a URI pública equivalente e encaminhe os cabeçalhos da origem por meio do proxy reverso.

O Flyway aplica as migrations na inicialização. As contas Google são identificadas pelo `sub` do Google e as contas de desenvolvimento pelo e-mail normalizado, cada uma dentro do próprio provedor. Um login posterior atualiza nome, e-mail e foto do Google, preservando a identidade e o idioma já gravados.

O perfil `dev` fornece valores locais para `DB_URL`, `DB_USER` e `DB_PASSWORD`. Informe as três variáveis ao executar fora de `dev` e `test`. O OpenAPI por HTTP fica disponível em `/v3/api-docs` nos perfis `dev` e `test`.

## Contrato da Fase 0

| Método e URL | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/me` | Cookie de sessão, quando autenticado | `200` e `{id, email, name, avatarUrl, locale}` ou `401` em ProblemDetail. O campo `avatarUrl` aceita `null`. |
| `PATCH /api/me` | Cookie de sessão, cabeçalho CSRF e `{locale}` com `pt-BR` ou `en` | `200` com o perfil atualizado. |
| `POST /api/dev/login` | `{email, name}` em JSON e cabeçalho CSRF | `200` com o mesmo objeto de `/api/me` e cookie de sessão HttpOnly. `400` para validação, `403` para CSRF inválido. Disponível nos perfis `dev` e `test`. |
| `GET /oauth2/authorization/google` | Navegação no navegador | Redireciona para o Google quando as credenciais estão configuradas. |
| `GET /login/oauth2/code/google` | Parâmetros do retorno OAuth | Grava a sessão e redireciona para `/` em caso de sucesso, ou para `/login?error` em caso de falha. |
| `POST /logout` | Cabeçalho CSRF | `204`, invalida a sessão e limpa os cookies de sessão e CSRF. `403` para CSRF inválido. |

Faça `GET /api/me` antes do dev-login para receber o cookie `XSRF-TOKEN`, inclusive se a resposta for `401`. Envie o valor do cookie em `X-XSRF-TOKEN` no dev-login e no logout. Autenticação e logout renovam o ciclo do token. Faça outro `GET /api/me` para obter o token antes da próxima operação de escrita.

Erros retornam `application/problem+json` com um `code` estável. Erros de validação de campos incluem `errors` com itens `{field, code, message}`.

## Equipes e convites

O contrato das rotas `/api/teams` e `/api/invitations` está em `src/main/resources/openapi.json`. Os convites têm validade de sete dias e o limite é de 50 criações por equipe em uma janela móvel de 24 horas. O Mailpit captura os e-mails em desenvolvimento. Configure `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM` e `APP_BASE_URL` conforme o ambiente. `SMTP_USERNAME` e `SMTP_PASSWORD` são opcionais. Um usuário preenchido ativa a autenticação.
`SMTP_STARTTLS=true` ativa e exige STARTTLS, com padrão `false`. Os links nos e-mails têm a forma `${APP_BASE_URL}/invite/{token}`.

Em produção, configure `INVITATION_TOKEN_SECRET` com pelo menos 32 bytes aleatórios codificados em Base64, por exemplo com `openssl rand -base64 32`. Use a mesma chave em todas as instâncias. O banco armazena o hash do token, e o consumidor do evento usa a chave para gerar o mesmo link durante o reenvio. A rotação preserva os links já enviados. Se houver entregas pendentes feitas com a chave antiga, crie novos convites para elas. Em `dev` e `test`, omitir a variável ou deixá-la vazia usa uma chave fixa de desenvolvimento.

O limite padrão é de cinco tentativas de envio por convite, incluindo a primeira. Para ajustá-lo, configure `INVITATION_MAX_EMAIL_ATTEMPTS`.

## Entregas de hooks

O job consulta a fila de notificações a cada cinco segundos por padrão. A propriedade
`opendashboard.notifications.delivery-interval` aceita uma duração como `PT5S`.
`opendashboard.notifications.max-attempts` define o limite de tentativas, que é cinco por padrão.

O envio SMTP mantém um bloqueio na entrega e um bloqueio compartilhado no vínculo do destinatário
com a equipe. Uma remoção concorrente do membro pode aguardar o fim do envio. Se o SMTP aceitar o
e-mail e a transação falhar antes de gravar `SENT`, uma tentativa posterior pode repetir a mensagem.
Às 03h UTC, a limpeza diária remove entregas terminais e publicações concluídas do Modulith mais antigas
que `opendashboard.notifications.retention`, cujo padrão é `P30D`. A janela permite inspecionar os resultados
de envios e reprocessamentos antes de remover o histórico, inclusive os registros criados antes da V8.
Publicações sem data de conclusão e entregas pendentes ficam disponíveis para retry. A limpeza também
remove convites pendentes expirados e convites revogados de mais de 30 dias. Para revogações anteriores à
V8, a contagem começa na aplicação da migration, quando o banco passa a guardar essa data.

## Eventos de quadros

A rota SSE publica avisos após o commit. A configuração
`opendashboard.realtime.heartbeat-interval` controla o intervalo de heartbeat, de 25 segundos por padrão.
`opendashboard.realtime.connection-timeout` controla a duração de cada conexão, com limite de 30 minutos.

O servidor verifica a sessão ao abrir cada stream. O logout não encerra um stream já aberto no servidor.
Se o cliente mantiver a conexão, ela expira no prazo configurado e a próxima abertura exige uma sessão válida.
A remoção do membro ou a exclusão do quadro encerra os streams correspondentes imediatamente.

## Inicialização e health em produção

O perfil `prod` exige `DB_URL`, `DB_USER`, `DB_PASSWORD`, `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `INVITATION_TOKEN_SECRET`, `APP_BASE_URL` e `MAIL_FROM`.
A imagem usa JRE 25 e executa com UID 10001. O volume de anexos fica em `/data/attachments`.
Apenas `/actuator/health`, `/actuator/health/liveness` e `/actuator/health/readiness` são públicos sem sessão.
O readiness verifica o Postgres e o liveness é usado pelo `HEALTHCHECK`. O shutdown aguarda até 20 segundos
por fase de encerramento.

## Planos dos filtros de tarefas

Medi a consulta de `GET /api/boards/{id}/tasks` no PostgreSQL 17 com
`EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)`. O conjunto sintético tem 320.000 tarefas, 32 quadros
e 10.000 tarefas no quadro consultado. Executei `ANALYZE` antes e depois da V8 e aqueci a cache
com uma execução de cada consulta. A tabela mostra os nós de acesso a `tasks` e os buffers compartilhados
desses nós.

| Filtro | Antes da V8 | Após a V8 | Buffers |
| --- | --- | --- | ---: |
| Responsável (50 tarefas) | `Bitmap Heap Scan`, índice por quadro e 9.950 linhas descartadas | `Bitmap Index Scan` em `tasks_board_assignee_idx` com quadro e responsável | 405 → 53 |
| Prioridade urgente (103 tarefas) | `Bitmap Heap Scan`, índice por quadro e 9.897 linhas descartadas | `Bitmap Index Scan` em `tasks_board_priority_idx` com quadro e prioridade | 405 → 106 |
| Prazo até 08/01/2027 (223 tarefas) | `Parallel Bitmap Heap Scan`, índice por quadro e filtro pela data no heap | `Bitmap Index Scan` em `tasks_board_due_date_idx` com quadro e faixa de datas | 405 → 36 |
| Status (3.334 tarefas) | `BitmapAnd` do índice por quadro e de `tasks_status_id_position_key` | `BitmapAnd` mantém `tasks_status_id_position_key` e usa o prefixo de quadro do novo índice de prioridade | 438 → 370 |
| `q=needlephase6` (22 tarefas) | `Parallel Bitmap Heap Scan`, índice por quadro e `strpos` no heap | `BitmapAnd` combina o índice por quadro com o `BitmapOr` dos GIN `tasks_title_trgm_idx` e `tasks_description_trgm_idx` | 405 → 87 |

O filtro `q` usa `LIKE` sobre as mesmas expressões em minúsculas dos índices, com escape para preservar
a busca literal por `%`, `_` e `!`. Na medição acima, o plano completo de `q` levou 49,465 ms antes
e 1,516 ms depois. Termos curtos e filtros pouco seletivos podem usar outro plano.

## Testes e OpenAPI

```sh
./gradlew test
./gradlew generateOpenApiDocs
```

Os testes de integração e a geração do contrato usam PostgreSQL 17 via Testcontainers e precisam do Docker em execução. Os testes de equipes também usam um contêiner Mailpit para verificar a entrega SMTP. A segunda tarefa exporta `/v3/api-docs` no perfil de teste para `src/main/resources/openapi.json`, que o frontend usa para gerar os tipos.
