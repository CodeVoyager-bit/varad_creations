#!/usr/bin/env bash
# Nightly: whole database + photos to /var/backups/varad (cron on the server), then to off-site storage.
# MONGO_CONTAINER, UPLOADS_DIR and OFFSITE (an rclone target such as r2:bucket/varad) come from /etc/varad-backup.env.
# ponytail: never pruned, here or off-site (about 8 MB a night); add a retention rule as the shop grows.
set -euo pipefail
umask 077
. /etc/varad-backup.env
: "${MONGO_CONTAINER:?}" "${UPLOADS_DIR:?}" "${OFFSITE:?}"
dir=/var/backups/varad
mkdir -p "$dir"
stamp=$(date -u +%Y%m%dT%H%MZ)
trap 'logger -t varad-backup "FAILED at line $LINENO"' ERR
docker exec "$MONGO_CONTAINER" sh -c 'exec mongodump --quiet --archive --gzip --oplog -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' > "$dir/db.part"
gzip -t "$dir/db.part"
mv "$dir/db.part" "$dir/db-$stamp.archive.gz"
tar -C "$UPLOADS_DIR" --exclude='*.mp4' --exclude='*.mov' --exclude='*.webm' -czf "$dir/uploads-$stamp.tar.gz" .
# --ignore-existing: names carry their time, so a copy already there is never overwritten
rclone copy "$dir" "$OFFSITE" --include '*.gz' --ignore-existing
# product videos are big and never change: each goes off-site once, not into every night's archive
rclone copy "$UPLOADS_DIR" "$OFFSITE/videos" --include '*.{mp4,mov,webm}' --ignore-existing
logger -t varad-backup "ok $stamp"
