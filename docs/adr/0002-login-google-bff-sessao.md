# ADR 0002: Login Google no estilo BFF, com sessão em cookie

**Status:** aceito (03/12/2026)

## Contexto
O login é exclusivamente pelo Google. Uma alternativa seria a SPA receber o ID token e usar um JWT próprio, guardado no navegador. Isso expõe o token a XSS e obriga a tratar refresh e revogação.

## Decisão
- O Spring Security faz o `oauth2Login` com o Google. A sessão fica num cookie HttpOnly e é persistida pelo Spring Session JDBC.
- Front e API são servidos na mesma origem: proxy do Vite em dev e proxy reverso em produção. Não existe CORS.
- CSRF via `CookieCsrfTokenRepository`: o front envia o header `X-XSRF-TOKEN`.
- No primeiro login, o `User` é criado a partir do `sub`, do e-mail, do nome e da foto do Google.
- Para desenvolvimento e testes há o **dev-login** (`POST /api/dev/login`), que existe só nos perfis `dev` e `test` e tem um teste garantindo que ele não existe em produção.

## Consequências
- Nenhum token fica no navegador. Logout e expiração são controlados no servidor.
- Os testes E2E e os agentes conseguem logar sem uma conta Google.
- Front e API precisam estar no mesmo domínio em produção.
