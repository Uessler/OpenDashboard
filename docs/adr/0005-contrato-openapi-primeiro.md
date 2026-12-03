# ADR 0005: O contrato OpenAPI vem primeiro, e os tipos do front são gerados

**Status:** aceito (03/12/2026)

## Contexto
O frontend e o backend são feitos por agentes diferentes, em paralelo.

## Decisão
- Em cada fase, o backend entrega primeiro os controllers e DTOs (podem ser stubs), e o springdoc expõe o OpenAPI em `/v3/api-docs`.
- Uma cópia do contrato fica versionada em `backend/src/main/resources/openapi.json`, gerada por uma task do Gradle.
- O front gera `src/shared/api/schema.d.ts` com openapi-typescript (`pnpm gen:api`) e usa um cliente tipado (openapi-fetch).
- A CI falha se os tipos gerados estiverem desatualizados em relação ao `openapi.json`.

## Consequências
- O front pode começar assim que o contrato existir, sem esperar a implementação.
- Mudar o contrato exige regenerar e versionar os tipos, e o desvio fica visível no diff.
