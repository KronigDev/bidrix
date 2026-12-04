# Gemeinsame Hilfen für backup.sh, restore.sh und verify-backup.sh (wird per `source` geladen).
#
# Umgebungsvariablen:
#   BIDRIX_COMPOSE   Compose-Aufruf (Standard: "docker compose"; im Test ":" = No-op)
#   BIDRIX_DB_EXEC   Befehl, der im DB-Container ausführt (Standard: "$BIDRIX_COMPOSE exec -T bidrix-db")
#   BIDRIX_DB_APP_USER  Runtime-Rolle (Standard: bidrix_app)
#   BACKUP_DIR        Zielverzeichnis (Standard: ./backups)
#   BACKUP_KEEP       Anzahl aufbewahrter Backups (Standard: 14)

set -euo pipefail
umask 077

COMPOSE="${BIDRIX_COMPOSE:-docker compose}"
DB_EXEC="${BIDRIX_DB_EXEC:-$COMPOSE exec -T bidrix-db}"
APP_ROLE="${BIDRIX_DB_APP_USER:-bidrix_app}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_KEEP="${BACKUP_KEEP:-14}"

die() {
  printf 'Fehler: %s\n' "$*" >&2
  exit 1
}

info() {
  printf '%s\n' "$*" >&2
}

# Führt einen Befehl im DB-Container aus. $DB_EXEC wird bewusst in Wörter zerlegt.
db() {
  # shellcheck disable=SC2086
  $DB_EXEC "$@"
}

# Shell-Snippet im DB-Container; dort sind POSTGRES_USER und POSTGRES_DB gesetzt.
db_sh() {
  db sh -c "$1"
}

db_name() {
  db_sh 'printf %s "$POSTGRES_DB"'
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# Prüft Prüfsumme (falls vorhanden) und Lesbarkeit des Archivs, ohne die Datenbank zu verändern.
verify_archive() {
  local file="$1"
  [ -f "$file" ] || die "Backup-Datei nicht gefunden: $file"
  if [ -f "$file.sha256" ]; then
    local expected actual
    expected="$(cut -d' ' -f1 <"$file.sha256")"
    actual="$(sha256_of "$file")"
    [ "$expected" = "$actual" ] || die "Prüfsumme stimmt nicht: $file ist beschädigt oder verändert."
  else
    info "Hinweis: keine Prüfsummendatei $file.sha256 – nur Archivstruktur wird geprüft."
  fi
  db pg_restore --list <"$file" >/dev/null 2>&1 || die "Kein gültiges pg_dump-Archiv: $file"
}

# Nur einfache PostgreSQL-Bezeichner zulassen: sie werden in Shell-Befehle im Container eingesetzt.
require_ident() {
  case "$1" in
    '' | [!a-z_]* | *[!a-z0-9_]*) die "Ungültiger Bezeichner: \"$1\" (erlaubt: a-z, 0-9, _)" ;;
  esac
}

# Setzt die Datenbank-Rechte wie das Init-Skript (nach CREATE DATABASE nötig). Datenbank und Rolle sind geprüfte
# Bezeichner; im SQL werden sie zusätzlich per format(%I) gequotet.
apply_database_acl() {
  local database="$1"
  require_ident "$database"
  require_ident "$APP_ROLE"
  db_sh "psql -v ON_ERROR_STOP=1 --no-psqlrc -q -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -v db=$database -v role=$APP_ROLE" <<'SQL'
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO %I', :'db', :'role')
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'role') \gexec
SQL
}
