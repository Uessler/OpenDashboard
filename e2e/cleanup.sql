-- Limpa os dados criados pelos testes E2E no banco de dev.
-- Usuários de teste: *@e2e.opendashboard.test. Equipes de teste: nome começando com "E2E ".
BEGIN;

CREATE TEMP TABLE e2e_users ON COMMIT DROP AS
    SELECT id FROM users WHERE email LIKE '%@e2e.opendashboard.test';
CREATE TEMP TABLE e2e_teams ON COMMIT DROP AS
    SELECT id FROM teams WHERE name LIKE 'E2E %';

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
DELETE FROM spring_session WHERE principal_name IN (SELECT id::text FROM e2e_users);
DELETE FROM users WHERE id IN (SELECT id FROM e2e_users);

COMMIT;
