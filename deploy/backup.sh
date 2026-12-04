#!/usr/bin/env bash
# Backup diário do Postgres e dos anexos. Veja docs/04-deploy.md ("Backup e restauração").
# Uso: deploy/backup.sh [pasta-de-destino]   (padrão: ~/opendashboard-backups)
# Agende com cron, por exemplo: 30 3 * * * /home/ubuntu/OpenDashboard/deploy/backup.sh >> ~/backup.log 2>&1
set -euo pipefail

cd "$(dirname "$0")"
DEST="${1:-$HOME/opendashboard-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
COMPOSE=(docker compose -f compose.prod.yml --env-file .env.prod)

mkdir -p "$DEST"
chmod 700 "$DEST"

# Banco: formato custom (restaura com pg_restore).
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DEST/db-$STAMP.dump"

# Anexos: copia o volume pelo container da API (o volume é montado em /data/attachments).
"${COMPOSE[@]}" exec -T api tar -C /data -czf - attachments > "$DEST/attachments-$STAMP.tar.gz"

# Retenção.
find "$DEST" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'attachments-*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete

echo "$(date -u +%FT%TZ) backup ok: $DEST/db-$STAMP.dump, $DEST/attachments-$STAMP.tar.gz"
