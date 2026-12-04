#!/usr/bin/env bash
# Stellt die Bidrix-Datenbank aus einem Backup wieder her. DESTRUKTIV: die aktuelle Datenbank wird ersetzt.
#   scripts/ops/restore.sh <backup.dump> [--confirm <datenbankname>] [--no-safety-backup]
# Ablauf: Prüfsumme + Archiv prüfen → Bestätigung → Sicherheitsbackup des Ist-Zustands → App stoppen →
#         Datenbank löschen und neu anlegen → pg_restore (eine Transaktion) → Migrationen → App starten.
# Funktioniert auch nach `docker compose down` + `docker compose up -d bidrix-db` (nur die DB läuft).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() {
  die "Aufruf: $0 <backup.dump> [--confirm <datenbankname>] [--no-safety-backup]"
}

file=''
confirm=''
safety=1
while [ $# -gt 0 ]; do
  case "$1" in
    --confirm)
      [ $# -ge 2 ] || usage
      confirm="$2"
      shift 2
      ;;
    --no-safety-backup)
      safety=0
      shift
      ;;
    -*) usage ;;
    *)
      [ -z "$file" ] || usage
      file="$1"
      shift
      ;;
  esac
done
[ -n "$file" ] || usage

verify_archive "$file"
target="$(db_name)"
[ -n "$target" ] || die "Zieldatenbank konnte nicht ermittelt werden"
require_ident "$target"

info "Wiederherstellung von $file"
info "Ziel: Datenbank \"$target\" (Compose-Projekt im aktuellen Verzeichnis: $(basename "$PWD"))"
info "ALLE aktuellen Daten dieser Datenbank werden ersetzt."
if [ -z "$confirm" ]; then
  if [ -t 0 ]; then
    printf 'Zur Bestätigung den Datenbanknamen eintippen: ' >&2
    IFS= read -r confirm || true
  else
    die "Keine Bestätigung: ohne Terminal ist --confirm $target erforderlich."
  fi
fi
[ "$confirm" = "$target" ] || die "Bestätigung \"$confirm\" passt nicht zur Zieldatenbank \"$target\" – abgebrochen."

if [ "$safety" = 1 ]; then
  info "Sicherheitsbackup des aktuellen Zustands …"
  BACKUP_DIR="$BACKUP_DIR/pre-restore" "$(dirname "${BASH_SOURCE[0]}")/backup.sh" >/dev/null
fi

info "Stoppe bidrix-app …"
$COMPOSE stop bidrix-app >/dev/null

info "Lege Datenbank \"$target\" neu an …"
# Eigentümer wird wieder der Owner (kein Superuser); ältere Volumes ohne BIDRIX_DB_OWNER_USER: der Superuser selbst.
db_sh 'dropdb --force -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" -O "${BIDRIX_DB_OWNER_USER:-$POSTGRES_USER}" "$POSTGRES_DB"'
apply_database_acl "$target"

info "Spiele Backup ein …"
# --role: alle Objekte entstehen als Owner, damit spätere Migrationen (ohne Superuser) sie ändern dürfen.
if ! db_sh 'exec pg_restore -U "$POSTGRES_USER" --role="${BIDRIX_DB_OWNER_USER:-$POSTGRES_USER}" -d "$POSTGRES_DB" --no-owner --exit-on-error --single-transaction' <"$file"; then
  die "pg_restore fehlgeschlagen. Die Datenbank ist leer; das Sicherheitsbackup liegt in $BACKUP_DIR/pre-restore."
fi

# `up` statt `start`: funktioniert auch, wenn der App-Container nach `docker compose down` nicht mehr existiert.
# bidrix-migrate läuft dabei als Abhängigkeit (idempotent) und hebt ein älteres Backup auf den aktuellen Schemastand.
info "Migrationen und Start von bidrix-app …"
$COMPOSE up -d --wait bidrix-app >/dev/null
info "Wiederherstellung abgeschlossen."
