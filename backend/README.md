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

## Contrato da Fase 0

| Método e URL | Entrada | Resposta |
| --- | --- | --- |
| `GET /api/me` | Cookie de sessão, quando autenticado | `200` e `{id, email, name, avatarUrl, locale}` ou `401` em ProblemDetail. O campo `avatarUrl` aceita `null`. |
| `POST /api/dev/login` | `{email, name}` em JSON e cabeçalho CSRF | `200` com o mesmo objeto de `/api/me` e cookie de sessão HttpOnly. `400` para validação, `403` para CSRF inválido. Disponível nos perfis `dev` e `test`. |
| `GET /oauth2/authorization/google` | Navegação no navegador | Redireciona para o Google quando as credenciais estão configuradas. |
| `GET /login/oauth2/code/google` | Parâmetros do retorno OAuth | Grava a sessão e redireciona para `/` em caso de sucesso, ou para `/login?error` em caso de falha. |
| `POST /logout` | Cabeçalho CSRF | `204`, invalida a sessão e limpa os cookies de sessão e CSRF. `403` para CSRF inválido. |

Faça `GET /api/me` antes do dev-login para receber o cookie `XSRF-TOKEN`, inclusive se a resposta for `401`. Envie o valor do cookie em `X-XSRF-TOKEN` no dev-login e no logout. Autenticação e logout renovam o ciclo do token. Faça outro `GET /api/me` para obter o token antes da próxima operação de escrita.

Erros retornam `application/problem+json`. Erros de validação de campos incluem `errors` com itens `{field, code, message}`.

## Testes e OpenAPI

```sh
./gradlew test
./gradlew generateOpenApiDocs
```

Os testes de integração e a geração do contrato usam PostgreSQL 17 via Testcontainers e precisam do Docker em execução. A segunda tarefa exporta `/v3/api-docs` no perfil de teste para `src/main/resources/openapi.json`, que o frontend usa para gerar os tipos.
