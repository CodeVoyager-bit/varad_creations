#!/usr/bin/env bash
# Nightly: whole database + photos to /var/backups/varad (cron on the server).
# MONGO_CONTAINER and UPLOADS_DIR come from /etc/varad-backup.env.
# ponytail: same server only and never pruned; add off-site copies and a retention rule as the shop grows.
set -euo pipefail
umask 077
. /etc/varad-backup.env
: "${MONGO_CONTAINER:?}" "${UPLOADS_DIR:?}"
dir=/var/backups/varad
mkdir -p "$dir"
stamp=$(date -u +%Y%m%dT%H%MZ)
trap 'logger -t varad-backup "FAILED at line $LINENO"' ERR
docker exec "$MONGO_CONTAINER" sh -c 'exec mongodump --quiet --archive --gzip --oplog -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' > "$dir/db.part"
gzip -t "$dir/db.part"
mv "$dir/db.part" "$dir/db-$stamp.archive.gz"
tar -C "$UPLOADS_DIR" -czf "$dir/uploads-$stamp.tar.gz" .
logger -t varad-backup "ok $stamp"
