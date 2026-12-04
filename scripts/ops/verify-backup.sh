#!/usr/bin/env bash
# Probe-Restore: spielt ein Backup in eine Wegwerf-Datenbank im DB-Container ein, zählt die Zeilen aller Tabellen
# und löscht die Wegwerf-Datenbank wieder. Die produktive Datenbank wird nicht verändert.
#   scripts/ops/verify-backup.sh <backup.dump>
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ $# -eq 1 ] || die "Aufruf: $0 <backup.dump>"
file="$1"
verify_archive "$file"

scratch="bidrix_verify_$(date -u +%Y%m%d%H%M%S)_$$"
cleanup() {
  db_sh "dropdb --if-exists --force -U \"\$POSTGRES_USER\" $scratch" >/dev/null 2>&1 || true
}
trap cleanup EXIT

info "Probe-Restore in Wegwerf-Datenbank $scratch …"
db_sh "createdb -U \"\$POSTGRES_USER\" $scratch"
db_sh "exec pg_restore -U \"\$POSTGRES_USER\" -d $scratch --no-owner --no-acl --exit-on-error --single-transaction" <"$file" ||
  die "Probe-Restore fehlgeschlagen – Backup ist NICHT verwendbar."

info "Zeilen je Tabelle:"
db_sh "psql -v ON_ERROR_STOP=1 --no-psqlrc -U \"\$POSTGRES_USER\" -d $scratch -At -F ' | '" <<'SQL'
SELECT table_schema || '.' || table_name,
       (xpath('/row/c/text()',
              query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
FROM information_schema.tables
WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY 1;
SQL

printf 'Backup OK: %s\n' "$file"
