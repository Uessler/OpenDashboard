# ADR 0004: Hooks disparados por eventos persistentes (outbox)

**Status:** aceito (03/12/2026)

## Contexto
Uma falha no envio de e-mail não pode bloquear a mudança na tarefa, e nenhuma notificação pode se perder.

## Decisão
- O módulo `task` publica `TaskChanged`, com taskId, quem mudou, quando e a lista de mudanças (campo, antes e depois).
- O Event Publication Registry do Spring Modulith grava o evento **na mesma transação** da mudança, fazendo o papel de um outbox.
- O módulo `notification` escuta o evento com `@ApplicationModuleListener` (assíncrono), avalia os hooks da tarefa e envia pelo port `NotificationSender`.
- Eventos que não foram concluídos são reprocessados na inicialização e por um job agendado.
- Os destinatários são sempre **membros da equipe**, checados no envio. Quem saiu da equipe deixa de receber.

## Consequências
- A entrega é *at-least-once*: um e-mail pode chegar duplicado em casos raros, o que é aceitável.
- Um canal novo é só mais um adapter de `NotificationSender`.
