#!/usr/bin/env bash
# Erstellt ein PostgreSQL-Backup (pg_dump, Custom-Format) des laufenden Compose-Stacks.
#   scripts/ops/backup.sh            → ./backups/bidrix-<UTC-Zeit>.dump (+ .sha256)
# Danach wird das Archiv mit pg_restore --list geprüft und auf BACKUP_KEEP Dateien rotiert.
# Ein Backup ist erst mit verify-backup.sh (Probe-Restore) nachweislich wiederherstellbar.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

case "$BACKUP_KEEP" in
  '' | *[!0-9]*) die "BACKUP_KEEP muss eine positive Zahl sein" ;;
esac
[ "$BACKUP_KEEP" -ge 1 ] || die "BACKUP_KEEP muss mindestens 1 sein"

mkdir -p "$BACKUP_DIR"
name="bidrix-$(date -u +%Y%m%dT%H%M%SZ).dump"
file="$BACKUP_DIR/$name"
[ ! -e "$file" ] || die "$file existiert bereits"
partial="$file.partial"
trap 'rm -f "$partial"' EXIT

info "Sichere Datenbank nach $file …"
db_sh 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' >"$partial"
db pg_restore --list <"$partial" >/dev/null || die "Das erzeugte Archiv ist nicht lesbar – Backup verworfen."
mv "$partial" "$file"
(cd "$BACKUP_DIR" && printf '%s  %s\n' "$(sha256_of "$name")" "$name" >"$name.sha256")

# Rotation: nur die neuesten BACKUP_KEEP Dateien behalten (Dateinamen sind zeitlich sortierbar).
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'bidrix-*.dump' | sort -r | tail -n "+$((BACKUP_KEEP + 1))" |
  while IFS= read -r old; do
    rm -f "$old" "$old.sha256"
    info "Rotation: $(basename "$old") entfernt"
  done

info "Backup fertig ($(wc -c <"$file" | tr -d ' ') Bytes)."
printf '%s\n' "$file"
