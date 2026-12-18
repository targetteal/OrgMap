#!/bin/sh
# One-shot data restore hook for the OrgMap Coolify deployment.
# Applies the bundle served at ORGMAP_RESTORE_URL once per ORGMAP_RESTORE_NAME;
# later deploys skip through the marker kept in the data volume.
set -eu
ROOT=/var/lib/orgmap
NAME=${ORGMAP_RESTORE_NAME:-}
URL=${ORGMAP_RESTORE_URL:-}
if [ -z "$NAME" ] || [ -z "$URL" ]; then
  echo 'restore not requested'
  exit 0
fi
case "$NAME" in
  *[!a-zA-Z0-9_-]*) echo 'invalid ORGMAP_RESTORE_NAME' >&2; exit 1 ;;
esac
MARK="$ROOT/.restored-$NAME"
if [ -f "$MARK" ]; then
  echo "restore $NAME already applied"
  exit 0
fi

# restore-new needs a fresh cluster: empty data root and no other databases.
find "$ROOT" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
for d in $(PGPASSWORD="$ORGMAP_DB_PASSWORD" psql -h /var/run/postgresql -U orgmap_migrator -d postgres -Atc "select datname from pg_database where not datistemplate and datname <> 'postgres'"); do
  PGPASSWORD="$ORGMAP_DB_PASSWORD" psql -h /var/run/postgresql -U orgmap_migrator -d postgres -Atc "drop database \"$d\" with (force)" >/dev/null
done
# configureIamMail refuses a pre-existing local role; drop it so restore can provision a fresh one.
PGPASSWORD="$ORGMAP_DB_PASSWORD" psql -h /var/run/postgresql -U orgmap_migrator -d postgres -Atc "drop role if exists orgmap_iam_mail_local" >/dev/null

rm -rf "/backups/$NAME"
mkdir -p "/backups/$NAME"
node -e 'const fs=require("fs"); fetch(process.argv[1]).then(r=>{ if(!r.ok) throw Error("http "+r.status); return r.arrayBuffer() }).then(b=>{ fs.writeFileSync("/tmp/restore.tar.gz", Buffer.from(b)); console.log("downloaded", b.byteLength) })' "$URL"
tar -xzf /tmp/restore.tar.gz -C /backups
rm -f /tmp/restore.tar.gz
if [ ! -d "/backups/$NAME/bundle" ]; then
  echo "bundle $NAME missing" >&2
  exit 1
fi
node --import tsx ops/docker/operator.ts restore-new "$NAME"
touch "$MARK"
echo "RESTORE_OK $NAME"
