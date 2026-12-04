<#
.SYNOPSIS
  Stellt die Bidrix-Datenbank aus einem Backup wieder her (Gegenstueck zu restore.sh). DESTRUKTIV.
.DESCRIPTION
  Pruefsumme und Archiv pruefen -> Bestaetigung (Datenbankname) -> Sicherheitsbackup des Ist-Zustands -> App stoppen ->
  Datenbank loeschen und neu anlegen -> pg_restore in einer Transaktion -> Migrationen -> App starten.
  Im Verzeichnis mit compose.yaml ausfuehren.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/ops/restore.ps1 -File backups\bidrix-20261203T210454Z.dump -ConfirmDatabase bidrix
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$File,
  [string]$ConfirmDatabase = '',
  [switch]$NoSafetyBackup,
  [string]$BackupDir = $(if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { './backups' })
)
$ErrorActionPreference = 'Stop'
$Service = 'bidrix-db'
$AppRole = $(if ($env:BIDRIX_DB_APP_USER) { $env:BIDRIX_DB_APP_USER } else { 'bidrix_app' })

function Invoke-Compose {
  & docker compose @args
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($args -join ' ') ist fehlgeschlagen (Exit $LASTEXITCODE)" }
}

if (-not (Test-Path -PathType Leaf $File)) { throw "Backup-Datei nicht gefunden: $File" }
$File = (Resolve-Path $File).Path
if (Test-Path "$File.sha256") {
  $expected = ((Get-Content -Raw "$File.sha256").Trim() -split '\s+')[0]
  $actual = (Get-FileHash -Algorithm SHA256 -Path $File).Hash.ToLowerInvariant()
  if ($expected -ne $actual) { throw "Pruefsumme stimmt nicht: $File ist beschaedigt oder veraendert." }
}
else {
  Write-Warning "Keine Pruefsummendatei $File.sha256 - nur die Archivstruktur wird geprueft."
}

$inner = '/tmp/bidrix-restore.dump'
Invoke-Compose cp $File "${Service}:$inner"
try {
  & docker compose exec -T $Service pg_restore --list $inner | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Kein gueltiges pg_dump-Archiv: $File" }

  $target = (& docker compose exec -T $Service printenv POSTGRES_DB).Trim()
  if (-not $target) { throw 'Zieldatenbank konnte nicht ermittelt werden' }
  if ($target -notmatch '^[a-z_][a-z0-9_]{0,62}$') { throw "Ungueltiger Datenbankname: $target" }
  if ($AppRole -notmatch '^[a-z_][a-z0-9_]{0,62}$') { throw "Ungueltiger Rollenname: $AppRole" }
  Write-Host "Wiederherstellung von $File"
  Write-Host "Ziel: Datenbank `"$target`" (Compose-Projekt in $((Get-Location).Path))"
  Write-Host 'ALLE aktuellen Daten dieser Datenbank werden ersetzt.'
  if (-not $ConfirmDatabase) {
    if (-not [Environment]::UserInteractive -or [Console]::IsInputRedirected) {
      throw "Keine Bestaetigung: ohne Terminal ist -ConfirmDatabase $target erforderlich."
    }
    $ConfirmDatabase = Read-Host 'Zur Bestaetigung den Datenbanknamen eintippen'
  }
  if ($ConfirmDatabase -ne $target) {
    throw "Bestaetigung `"$ConfirmDatabase`" passt nicht zur Zieldatenbank `"$target`" - abgebrochen."
  }

  if (-not $NoSafetyBackup) {
    Write-Host 'Sicherheitsbackup des aktuellen Zustands ...'
    & (Join-Path $PSScriptRoot 'backup.ps1') -BackupDir (Join-Path $BackupDir 'pre-restore') | Out-Null
  }

  Write-Host 'Stoppe bidrix-app ...'
  Invoke-Compose stop bidrix-app
  Write-Host "Lege Datenbank `"$target`" neu an ..."
  # Eigentuemer wird wieder der Owner (kein Superuser); aeltere Volumes ohne BIDRIX_DB_OWNER_USER: der Superuser.
  Invoke-Compose exec -T $Service sh -c 'dropdb --force -U $POSTGRES_USER $POSTGRES_DB && createdb -U $POSTGRES_USER -O ${BIDRIX_DB_OWNER_USER:-$POSTGRES_USER} $POSTGRES_DB'
  $acl = "REVOKE ALL ON DATABASE `"$target`" FROM PUBLIC;`nGRANT CONNECT, TEMPORARY ON DATABASE `"$target`" TO `"$AppRole`";`n"
  $acl | & docker compose exec -T $Service sh -c 'psql -v ON_ERROR_STOP=1 --no-psqlrc -q -U $POSTGRES_USER -d $POSTGRES_DB'
  if ($LASTEXITCODE -ne 0) { throw 'Datenbankrechte konnten nicht gesetzt werden' }

  Write-Host 'Spiele Backup ein ...'
  # --role: alle Objekte entstehen als Owner, damit spaetere Migrationen (ohne Superuser) sie aendern duerfen.
  & docker compose exec -T $Service sh -c ('pg_restore -U $POSTGRES_USER --role=${BIDRIX_DB_OWNER_USER:-$POSTGRES_USER} -d $POSTGRES_DB --no-owner --exit-on-error --single-transaction ' + $inner)
  if ($LASTEXITCODE -ne 0) {
    throw "pg_restore fehlgeschlagen. Die Datenbank ist leer; das Sicherheitsbackup liegt in $(Join-Path $BackupDir 'pre-restore')."
  }
}
finally {
  & docker compose exec -T $Service rm -f $inner
}

# `up` statt `start`: funktioniert auch, wenn der App-Container nach `docker compose down` nicht mehr existiert.
# bidrix-migrate laeuft dabei als Abhaengigkeit (idempotent).
Write-Host 'Migrationen und Start von bidrix-app ...'
Invoke-Compose up -d --wait bidrix-app
Write-Host 'Wiederherstellung abgeschlossen.'
