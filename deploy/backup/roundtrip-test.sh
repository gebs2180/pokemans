#!/usr/bin/env bash
# Backup and restore, end to end, against the real schema (CI runs it; also by hand from a checkout, with Docker):
#   bash deploy/backup/roundtrip-test.sh
# It builds the backup image, makes a throwaway Postgres with every migration applied and a few rows, and local
# folders in place of the R2 buckets and the off-site remote. Then it runs the real scripts as the server and
# Zach's machine would: backup.sh, backup-check.sh, restore-test.sh, decrypt-dump.sh with the documented
# pg_restore, and restore-photos.sh. It also checks that a missing photo copy and a wrong key are caught.
# Everything it makes is named rawmark-roundtrip-<pid> and removed at the end. BACKUP_IMAGE skips the build.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
migrations="backend/app/src/main/resources/db/migration"
# Git Bash on Windows would otherwise rewrite the paths inside the containers.
export MSYS_NO_PATHCONV=1
name="rawmark-roundtrip-$$"
image="${BACKUP_IMAGE:-$name}"

cleanup() {
  docker rm -fv "$name-db" > /dev/null 2>&1 || true
  docker volume rm "$name" > /dev/null 2>&1 || true
  docker network rm "$name" > /dev/null 2>&1 || true
  [[ -n "${BACKUP_IMAGE:-}" ]] || docker image rm "$name" > /dev/null 2>&1 || true
}
trap cleanup EXIT

step() { echo; echo "== $*"; }
fail() { echo "roundtrip-test: FAILED: $*" >&2; exit 1; }

if [[ -z "${BACKUP_IMAGE:-}" ]]; then
  step "Build the backup image"
  docker build --quiet -t "$image" deploy/backup > /dev/null
fi

step "Postgres with every migration"
docker network create "$name" > /dev/null
docker volume create "$name" > /dev/null
docker run -d --name "$name-db" --network "$name" -e POSTGRES_USER=pokemans -e POSTGRES_PASSWORD=pokemans \
  -e POSTGRES_DB=pokemans postgres:18 > /dev/null
# Over TCP: the server the image runs while initializing only listens on its socket.
for _ in $(seq 60); do
  docker exec "$name-db" pg_isready -q -h 127.0.0.1 -U pokemans -d pokemans && break
  sleep 1
done
docker exec "$name-db" pg_isready -q -h 127.0.0.1 -U pokemans -d pokemans || {
  docker logs "$name-db" >&2
  fail "Postgres didn't start"
}
sql() { docker exec -i "$name-db" psql -v ON_ERROR_STOP=1 -q -h 127.0.0.1 -U pokemans -d "${db:-pokemans}" "$@"; }

# Flyway's history table, as far as restore-test.sh reads it.
sql -c "create table flyway_schema_history (installed_rank serial primary key, version text, success boolean not null)"
apply() {
  sql --single-transaction < "$1" > /dev/null || fail "$(basename "$1") didn't apply"
}
# Rows go in right after V2, so every later migration also runs over data, as it does on the server.
seed() {
  sql <<'SQL'
insert into org values ('00000000-0000-0000-0000-000000000001', 'Round trip', 'COLLECTOR', now());
insert into app_user values ('00000000-0000-0000-0000-000000000002', 'test|roundtrip', null, now());
insert into collection values ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001',
  'Cards', '00000000-0000-0000-0000-000000000002', now());
insert into card_item (id, org_id, collection_id, label, is_lot, quantity, created_by, created_at)
  values ('00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000003', 'Card', false, 1, '00000000-0000-0000-0000-000000000002', now());
insert into photo (id, org_id, card_item_id, side, status, storage_key, content_type, declared_size, created_by, created_at)
  values ('00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000004', 'FRONT', 'PASSED', 'org/card/front.jpg', 'image/jpeg', 10,
  '00000000-0000-0000-0000-000000000002', now());
SQL
}
count=0
# A for loop, not `while read`: sql reads stdin, and would eat the list.
for file in $(cd "$migrations" && ls V*.sql | sort -V); do
  apply "$migrations/$file"
  version=${file%%__*}
  sql -c "insert into flyway_schema_history (version, success) values ('${version#V}', true)"
  if [[ "$version" == V2 ]]; then seed; fi
  count=$((count + 1))
done
for file in "$migrations"/R__*.sql; do apply "$file"; done
(( count > 2 )) || fail "no migrations found in $migrations"
echo "applied $count versioned migrations"

step "A key pair, and two photos in the photo bucket"
identity=$(docker run --rm "$image" age-keygen 2> /dev/null | grep '^AGE-SECRET-KEY-')
recipient=$(docker run --rm -e K="$identity" "$image" bash -c 'printf "%s\n" "$K" | age-keygen -y')
wrong=$(docker run --rm "$image" age-keygen 2> /dev/null | grep '^AGE-SECRET-KEY-')
# Backdated: backup.sh leaves photos under an hour old for the next night.
docker run --rm --user root -v "$name:/data" "$image" bash -c '
  mkdir -p /data/photos/photo-bucket/org/card /data/backups/backup-bucket/photos-age /data/offsite /data/out
  # (A folder that is missing is an error here, but just empty in a bucket, hence photos-age.)
  printf "\xff\xd8\xff\xe0front" > /data/photos/photo-bucket/org/card/front.jpg
  printf "\x89PNGback" > "/data/photos/photo-bucket/org/card/back side.png"
  touch -d "3 hours ago" /data/photos/photo-bucket/org/card/*
  chown -R postgres:postgres /data'

# The scripts see the same variables as in compose.prod.yml, with alias remotes on the volume for R2.
run() {
  docker run --rm -i --network "$name" -v "$name:/data" \
    -e PGHOST="$name-db" -e PGDATABASE=pokemans -e PGUSER=pokemans -e PGPASSWORD=pokemans \
    -e PHOTO_BUCKET=photo-bucket -e BACKUP_BUCKET=backup-bucket -e BACKUP_AGE_RECIPIENT="$recipient" \
    -e RCLONE_CONFIG_PHOTOS_TYPE=alias -e RCLONE_CONFIG_PHOTOS_REMOTE=/data/photos \
    -e RCLONE_CONFIG_BACKUPS_TYPE=alias -e RCLONE_CONFIG_BACKUPS_REMOTE=/data/backups \
    -e OFFSITE_REMOTE=:local: -e OFFSITE_PATH=/data/offsite -e DISK_WARN_PERCENT="${disk_warn:-101}" "$@"
}

step "backup.sh and backup-check.sh"
run "$image" bash -c 'backup.sh && backup-check.sh'

step "restore-test.sh"
run -e AGE_IDENTITY="$identity" "$image" restore-test.sh

step "decrypt-dump.sh and pg_restore, as in docs/hosting.md (Restore after a disaster)"
run -e AGE_IDENTITY="$identity" "$image" decrypt-dump.sh /data/out
# As after a bad migration: the database has a newer table that references an old one, which `pg_restore --clean`
# can't drop around. So the documented way moves the database aside and restores into an empty one.
sql -c "create table newer (org_id uuid references org (id)); delete from photo"
db=postgres sql -c "alter database pokemans rename to pokemans_broken"
docker exec "$name-db" createdb -h 127.0.0.1 -U pokemans pokemans
run "$image" pg_restore --no-owner --exit-on-error -d pokemans /data/out/restore.dump
rows="select (select count(*) from org) || ' ' || (select count(*) from card_item) || ' ' || (select count(*) from photo)"
restored=$(sql -tAc "$rows")
[[ "$restored" == "1 1 1" ]] || fail "the restored database has '$restored' orgs, cards and photos, not 1 1 1"
echo "restored: $restored (orgs, cards, photos)"

step "restore-photos.sh brings back a lost photo"
run "$image" bash -c 'cp "/data/photos/photo-bucket/org/card/back side.png" /data/out/back.png
  rm "/data/photos/photo-bucket/org/card/back side.png"'
run -e AGE_IDENTITY="$identity" "$image" restore-photos.sh
run "$image" cmp "/data/photos/photo-bucket/org/card/back side.png" /data/out/back.png \
  || fail "the restored photo differs from the original"

step "A wrong key fails the restore test"
if out=$(run -e AGE_IDENTITY="$wrong" "$image" restore-test.sh 2>&1); then fail "restore-test.sh passed with the wrong key"; fi
grep -q "couldn't decrypt" <<< "$out" || fail "restore-test.sh failed for another reason: $out"

step "A filling disk fails the check, unless it has a ping of its own"
if out=$(disk_warn=0 run "$image" backup-check.sh 2>&1); then fail "backup-check.sh passed with the disk over the limit"; fi
grep -q 'disk is .* full' <<< "$out" || fail "backup-check.sh failed for another reason: $out"
# Nothing listens on that port: a ping that can't be sent doesn't fail the backup check either.
out=$(disk_warn=0 run -e DISK_HEALTHCHECK_URL=http://127.0.0.1:9/disk "$image" backup-check.sh 2>&1) \
  || fail "backup-check.sh failed on the disk with DISK_HEALTHCHECK_URL set: $out"
grep -q "couldn't ping DISK_HEALTHCHECK_URL" <<< "$out" || fail "the disk ping wasn't tried: $out"
if disk_warn=0 run "$image" backup-check.sh --disk-only > /dev/null 2>&1; then fail "--disk-only passed a full disk"; fi
run "$image" backup-check.sh --disk-only > /dev/null || fail "--disk-only failed with room to spare"

step "A missing encrypted photo fails the check"
run "$image" rm "/data/backups/backup-bucket/photos-age/org/card/front.jpg.age"
if out=$(run "$image" backup-check.sh 2>&1); then fail "backup-check.sh passed with a copy missing"; fi
grep -q '1 missing' <<< "$out" || fail "backup-check.sh failed for another reason: $out"

echo
echo "roundtrip-test: OK"
