-- Lista as pastas de anexos (relativas a ${ATTACHMENTS_DIR}) das tarefas que o cleanup.sql vai apagar.
-- Rode ANTES do cleanup.sql: depois dele as linhas já não existem. Só leitura.
SELECT DISTINCT 'tasks/' || a.task_id
  FROM attachments a
  JOIN tasks t ON t.id = a.task_id
  JOIN boards b ON b.id = t.board_id
  JOIN teams tm ON tm.id = b.team_id
 WHERE tm.name LIKE 'E2E %'
    OR t.creator_id IN (SELECT id FROM users WHERE email LIKE '%@e2e.opendashboard.test')
UNION
SELECT DISTINCT 'tasks/' || a.task_id
  FROM attachments a
  JOIN users u ON u.id = a.uploader_id
 WHERE u.email LIKE '%@e2e.opendashboard.test';
