# OpenDashboard: Critérios de aceite

Gerenciador de tarefas (estilo Jira/ClickUp) com visual simples e limpo.

> **Situação em 04/12/2026 (fim da Fase 6):** os itens marcados têm um teste automatizado (backend, Vitest ou E2E) ou foram verificados à mão. A suíte E2E roda com a JVM em inglês e `TZ=UTC`. Faltam:
> - **login com uma conta Google real** (1.1 e 1.3), porque depende das credenciais OAuth do usuário;
> - a **conferência visual** (12.1).
>
> A CI ficou verde no commit da Fase 6, com os jobs de backend, frontend, imagens Docker e E2E.

## 1. Autenticação
- [ ] O único jeito de entrar é com uma conta Google. Qualquer conta Google pode se cadastrar.
- [x] Quem acessa sem estar logado é mandado para a tela de login.
- [ ] No primeiro login, o usuário é criado com nome, e-mail e foto da conta Google.
- [x] A sessão continua ativa depois de recarregar a página. Logout encerra a sessão.

## 2. Equipes e convites
- [x] Qualquer usuário pode criar uma equipe e vira dono (OWNER) dela.
- [x] Dono e admins convidam pessoas por e-mail. O convite chega por e-mail e expira em 7 dias.
- [x] Um convidado que ainda não tem conta aceita o convite depois de entrar com o Google, usando o mesmo e-mail do convite.
- [x] Papéis: OWNER, ADMIN e MEMBER. Só OWNER e ADMIN gerenciam membros.
- [x] O usuário só vê equipes, quadros e tarefas das equipes de que participa.
- [x] Um usuário pode participar de várias equipes e alternar entre elas.

## 3. Quadros e status
- [x] Uma equipe pode ter vários quadros.
- [x] Todo quadro novo nasce com os status **A fazer**, **Em andamento** e **Concluído**.
- [x] Cada quadro pode criar, renomear, reordenar e remover os seus status.
- [x] Um status só pode ser removido depois que suas tarefas forem movidas para outro status.

## 4. Visualização em quadro (kanban)
- [x] Cada status é uma coluna, e cada tarefa é um card na coluna do seu status.
- [x] Arrastar um card para outra coluna muda o status, e a mudança persiste depois de recarregar.
- [x] Dá para reordenar os cards dentro da mesma coluna.
- [x] O card mostra título, prioridade, responsável (avatar), prazo, etiquetas e o número de subtarefas e comentários.

## 5. Visualização em lista
- [x] Mostra as mesmas tarefas do quadro em formato de tabela.
- [x] Dá para ordenar e filtrar por status, responsável, prioridade, etiqueta e prazo.
- [x] Alternar entre quadro e lista mantém os filtros (que ficam guardados na URL).

## 6. Tarefa
- [x] Campos:
  - título (obrigatório)
  - descrição (markdown)
  - status
  - prioridade (Baixa / Média / Alta / Urgente)
  - responsável
  - prazo
  - etiquetas
  - criador (preenchido automaticamente)
  - data de criação e de atualização
- [x] Subtarefas: uma tarefa pode ter tarefas filhas (um nível só), com progresso visível na tarefa pai.
- [x] Comentários: qualquer membro da equipe comenta. O autor pode editar e apagar os próprios comentários.
- [x] Anexos: upload de arquivos com até 25 MB cada. É possível baixar, remover e ver a prévia de imagens, PDF, vídeo, áudio e texto.
- [x] Dá para criar, editar e excluir tarefas.
- [x] Histórico: toda alteração é registrada (quem mudou, quando, campo, valor antes e depois) e aparece na tarefa.

## 7. Hooks de notificação
- [x] Os hooks são configurados no próprio formulário de criação da tarefa.
- [x] Depois de criada a tarefa, só o criador dela edita ou remove os hooks.
- [x] Gatilhos disponíveis:
  - a tarefa foi movida para o status X
  - qualquer mudança na tarefa
- [x] Canal disponível: e-mail. O modelo já prevê outros canais no futuro.
- [x] Destinatários: o próprio criador e/ou **membros da mesma equipe**. Não é permitido informar um e-mail fora da equipe.
- [x] O hook dispara quando **qualquer pessoa** faz uma mudança que bate com o gatilho, inclusive o próprio criador.
- [x] O e-mail informa a tarefa, o que mudou (antes e depois), quem mudou, quando, e traz um link para a tarefa. O texto vem no idioma do destinatário.
- [x] Uma falha no envio não bloqueia a alteração da tarefa. O envio é tentado de novo automaticamente.
- [x] Se um destinatário sai da equipe, ele para de receber os e-mails.

## 8. Tempo real
- [x] Quando alguém cria, move ou edita uma tarefa, a mudança aparece em poucos segundos para quem está com o mesmo quadro aberto, sem recarregar a página.

## 9. Internacionalização
- [x] A interface está disponível em pt-BR e en. O idioma padrão segue o navegador, e o usuário pode trocar nas preferências.
- [x] Os e-mails (convites e hooks) seguem o idioma do destinatário.

## 10. Segurança
- [x] Um usuário nunca acessa dados de uma equipe da qual não é membro. A API responde 404, e cada endpoint tem um teste para isso.
- [x] Toda requisição que altera dados exige um token CSRF válido.
- [x] O dev-login não existe em produção, e um teste garante isso.
- [x] Anexos só são baixados por um endpoint que confere a permissão. Nunca por URL pública.
- [x] Convites têm limite de envio: no máximo 50 por equipe por dia.
- [x] Nenhum segredo fica versionado (`.env` está no `.gitignore`).

## 11. Edição simultânea
- [x] Se duas pessoas editam a mesma tarefa, quem salvar com uma versão desatualizada recebe um aviso de conflito e pode recarregar. Nada é sobrescrito sem aviso.

## 12. Não funcionais
- [ ] Visual limpo e consistente: um único design system, com tema claro (o escuro é opcional).
- [x] Desktop é a prioridade. Em mobile, o layout pode ser simplificado, mas não pode quebrar.
- [x] A infra local (Postgres e Mailpit) sobe com `docker compose up -d`.
- [x] Erros da API seguem o formato ProblemDetail (RFC 9457), e o front mostra mensagens traduzidas.
- [x] A CI roda, a cada push:
  - os testes do backend, incluindo arquitetura e módulos;
  - lint, testes e build do front;
  - a checagem de que os tipos estão em dia com o contrato;
  - os testes E2E.

## 13. Acesso de LLMs (MCP)
- [x] O usuário cria, vê e revoga tokens pessoais de acesso numa tela própria. O token completo aparece uma única vez.
- [x] Uma LLM conectada a `/mcp` com o token lista equipes, quadros e tarefas e cria, edita e move tarefas. O histórico mostra o próprio usuário como autor.
- [x] O token só alcança as rotas do escopo do MCP. Ele não apaga nada, não administra a equipe e não cria outros tokens.
- [x] O token revogado ou expirado deixa de funcionar na hora. O token nunca aparece em log, e o banco guarda só o hash.

## 14. Tempo gasto e relatórios
- [x] Qualquer membro registra o tempo que gastou em uma tarefa (duração, dia e observação). Só o autor edita o registro; o autor, o dono e os admins apagam.
- [x] A tarefa mostra o total gasto, incluindo as subtarefas, e a lista de registros.
- [x] O relatório mostra o tempo da equipe, de cada pessoa e de cada tarefa, com filtro de período, pessoa e quadro, e pode ser baixado em planilha.
- [x] Um membro comum vê o total da equipe, mas, por pessoa e por tarefa, só o próprio tempo no relatório.
- [x] Excluir uma tarefa avisa quanto tempo registrado será perdido.
- [x] Uma LLM conectada registra tempo em uma tarefa em nome do usuário.

## 15. Relatórios de andamento
- [x] A aba Andamento mostra as tarefas paradas, atrasadas e sem responsável, com link para cada uma.
- [x] Mostra quantas tarefas foram criadas e entregues por semana, e quantas foram reabertas.
- [x] Mostra quanto tempo as tarefas levam até a entrega e quanto ficam em cada coluna.
- [x] Mostra a carga de cada pessoa. Um membro comum vê só a própria linha.
- [x] Um status finalizado pode não contar como entrega (por exemplo, "Cancelado").

## 16. Início
- [x] Mostra as minhas tarefas de todos os quadros da equipe: atrasadas, de hoje, dos próximos 7 dias, em andamento e a fazer. Dá para concluir ali e desfazer.
- [x] Mostra quantas tarefas estão em aberto, precisam de atenção e foram entregues na semana.
- [x] Mostra as últimas atividades da equipe e quanto já andou cada quadro.
- [x] No quadro, "Minhas tarefas" filtra sem impedir de arrastar.
- [x] No quadro, tarefas finalizadas sem mudança há mais de 2 semanas ficam recolhidas, com um botão para mostrar.
- [x] Em Minhas tarefas, aparecem todas as tarefas abertas atribuídas a mim, com o status de cada uma e filtros por atrasadas, em andamento e a fazer.
- [x] A aba Sem responsável mostra todas as tarefas abertas da equipe sem responsável, e dá para atribuí-las a mim ali.
