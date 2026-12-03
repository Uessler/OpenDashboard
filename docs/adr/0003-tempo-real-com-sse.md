# ADR 0003: Tempo real com SSE

**Status:** aceito (03/12/2026)

## Contexto
Quem está com um quadro aberto deve ver, sem recarregar, as mudanças que outras pessoas fazem. A condição era fazer isso sem custo alto.

## Decisão
- Server-Sent Events em `GET /api/boards/{id}/events`, publicados **depois do commit**.
- Cada evento é só um aviso, por exemplo `{type: "task.updated", taskId, boardId, version}`. O front invalida as queries no TanStack Query e busca os dados de novo.
- Com uma instância, os eventos circulam em memória. Com várias, entra um adapter usando `LISTEN/NOTIFY` do Postgres, atrás do port `RealtimePublisher`.

## Consequências
- Nenhuma infra extra, e usa o mesmo cookie de sessão do resto da API.
- A comunicação é só do servidor para o cliente. As ações continuam indo por REST.
- Edições simultâneas são resolvidas com optimistic locking (`@Version`, com resposta 409).
