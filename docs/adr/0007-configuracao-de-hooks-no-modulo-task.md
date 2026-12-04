# ADR 0007: Configuração dos hooks no módulo `task`, entrega no `notification`

**Status:** aceito (04/12/2026). Complementa o ADR 0004.

## Contexto
Os hooks são criados no mesmo formulário da tarefa, e `POST /api/boards/{boardId}/tasks` precisa aceitar `hooks[]` de forma atômica: se um hook for inválido, a tarefa não é criada.

O módulo `notification` já depende do `task`, porque escuta os eventos dele. Se o `task` chamasse o `notification` para gravar os hooks, os dois módulos ficariam em ciclo, e o `ApplicationModules.verify()` falharia.

## Decisão
- **A configuração do hook** (`Hook` e `HookRecipient`: CRUD, validação, permissão do criador) fica no módulo **`task`**. É uma configuração da tarefa, gravada na mesma transação que ela.
- **A entrega** fica no módulo **`notification`**, que:
  - escuta os eventos do `task`;
  - consulta os hooks pela API pública do `task`;
  - confere quem ainda é membro pela API do `team`;
  - renderiza o e-mail e envia pelo `NotificationSender`.
- A entrega usa uma tabela própria do `notification` (`notification_deliveries`), com uma linha por evento e destinatário, chave única e tentativas com backoff. Assim, uma falha com um destinatário não reenvia o e-mail para os outros.

## Consequências
- A dependência continua num sentido só: `notification` → `task`, `team` e `identity`.
- O módulo `notification` não tem endpoint de hooks. As rotas `/api/tasks/{id}/hooks` e `/api/hooks/{id}` ficam no `task`.
- Um canal novo continua sendo um adapter de `NotificationSender` e mais um valor em `channel`.
