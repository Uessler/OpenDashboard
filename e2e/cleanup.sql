-- Limpa os dados criados pelos testes E2E no banco de dev.
-- Usuários de teste: *@e2e.opendashboard.test. Equipes de teste: nome começando com "E2E ".
-- Ordem: quadros → convites/membros → equipes → tokens → tempo → sessões → usuários (FKs da V3, V5, V6, V7, V9 e V10).
-- Anexos: o SQL não passa pelo listener de TaskDeleted, então os arquivos ficam no disco.
-- Use e2e/cleanup-attachments.sql antes deste para listar as pastas a apagar (ver README).
BEGIN;

CREATE TEMP TABLE e2e_users ON COMMIT DROP AS
    SELECT id FROM users WHERE email LIKE '%@e2e.opendashboard.test';
CREATE TEMP TABLE e2e_teams ON COMMIT DROP AS
    SELECT id FROM teams WHERE name LIKE 'E2E %';

-- Comentários, anexos e histórico de usuários de teste em tarefas que não são de teste
-- (nas tarefas de teste, caem em cascata com a tarefa).
DELETE FROM comments WHERE author_id IN (SELECT id FROM e2e_users);
DELETE FROM attachments WHERE uploader_id IN (SELECT id FROM e2e_users);
DELETE FROM task_history WHERE actor_id IN (SELECT id FROM e2e_users);

-- Hooks (V7): destinatários de teste em hooks de tarefas que não são de teste, e a fila de
-- entregas (sem FK, mas guarda nomes e trechos: apaga também).
DELETE FROM task_hook_recipients WHERE user_id IN (SELECT id FROM e2e_users);
DELETE FROM notification_deliveries
 WHERE recipient_id IN (SELECT id FROM e2e_users)
    OR team_id IN (SELECT id FROM e2e_teams);

-- Quadros das equipes de teste (tarefas, subtarefas, status, etiquetas, task_labels,
-- comentários, anexos, histórico e hooks caem em cascata).
-- Tarefas criadas ou atribuídas a usuários de teste em outros quadros também saem.
DELETE FROM boards WHERE team_id IN (SELECT id FROM e2e_teams);
DELETE FROM tasks WHERE creator_id IN (SELECT id FROM e2e_users);
UPDATE tasks SET assignee_id = NULL WHERE assignee_id IN (SELECT id FROM e2e_users);

DELETE FROM invitations
 WHERE team_id IN (SELECT id FROM e2e_teams)
    OR invited_by IN (SELECT id FROM e2e_users)
    OR email LIKE '%@e2e.opendashboard.test';
DELETE FROM team_members
 WHERE team_id IN (SELECT id FROM e2e_teams)
    OR user_id IN (SELECT id FROM e2e_users);
DELETE FROM teams t
 WHERE t.id IN (SELECT id FROM e2e_teams)
   AND NOT EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.id);
-- Tokens pessoais (V9, fase 7). Guardado por to_regclass para o script rodar antes da V9 também.
DO $$
BEGIN
    IF to_regclass('personal_access_tokens') IS NOT NULL THEN
        DELETE FROM personal_access_tokens WHERE user_id IN (SELECT id FROM e2e_users);
    END IF;
END $$;
-- Registros de tempo (V10, fase 8) de usuários de teste em tarefas que não são de teste
-- (nas tarefas de teste, caem em cascata com a tarefa).
DO $$
BEGIN
    IF to_regclass('time_entries') IS NOT NULL THEN
        DELETE FROM time_entries WHERE user_id IN (SELECT id FROM e2e_users);
    END IF;
END $$;
DELETE FROM spring_session WHERE principal_name IN (SELECT id::text FROM e2e_users);
DELETE FROM users WHERE id IN (SELECT id FROM e2e_users);

COMMIT;
