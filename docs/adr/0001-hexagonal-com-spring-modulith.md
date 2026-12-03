# ADR 0001: Arquitetura hexagonal dentro de módulos do Spring Modulith

**Status:** aceito (03/12/2026)

## Contexto
O sistema depende de vários serviços externos que tendem a mudar: o provedor de login, o canal de notificação (hoje e-mail, amanhã outros), o armazenamento de arquivos e o tempo real. Além disso, três agentes de IA vão trabalhar em paralelo, então as fronteiras precisam ser verificadas por teste, não deixadas para a disciplina de cada um.

## Decisão
- Um único módulo Gradle, organizado por funcionalidade em módulos do Spring Modulith: `identity`, `team`, `board`, `task`, `notification`, `realtime` e `shared`.
- Dentro de cada módulo, hexagonal: `domain` (Java puro), `application` (casos de uso e ports) e `adapter`.
- As regras são verificadas por ArchUnit e por `ApplicationModules.verify()`.
- Consultas que só leem dados podem pular o domínio.

## Consequências
- O canal de notificação, o storage e o tempo real são trocados sem mexer nas regras de negócio.
- Há um pouco mais de código de mapeamento (entidade JPA ↔ domínio), e é um custo aceito.
- Dividir em vários módulos Gradle fica para quando houver um motivo concreto.
