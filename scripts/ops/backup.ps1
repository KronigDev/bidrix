<#
.SYNOPSIS
  Erstellt ein PostgreSQL-Backup des Bidrix-Compose-Stacks (Gegenstueck zu backup.sh fuer Windows/PowerShell).
.DESCRIPTION
  pg_dump (Custom-Format) laeuft im Container bidrix-db und schreibt dort nach /tmp; die Datei wird per
  `docker compose cp` binaersicher geholt (PowerShell 5.1 wuerde Binaerdaten in einer Pipe verfaelschen).
  Danach: Archivpruefung, SHA-256-Datei, Rotation auf -Keep Dateien. Im Verzeichnis mit compose.yaml ausfuehren.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/ops/backup.ps1 -BackupDir D:\bidrix-backups -Keep 30
#>
[CmdletBinding()]
param(
  [string]$BackupDir = $(if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { './backups' }),
  [ValidateRange(1, 100000)]
  [int]$Keep = $(if ($env:BACKUP_KEEP) { [int]$env:BACKUP_KEEP } else { 14 })
)
$ErrorActionPreference = 'Stop'
$Service = 'bidrix-db'

function Invoke-Compose {
  & docker compose @args
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($args -join ' ') ist fehlgeschlagen (Exit $LASTEXITCODE)" }
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$BackupDir = (Resolve-Path $BackupDir).Path
$name = 'bidrix-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ') + '.dump'
$file = Join-Path $BackupDir $name
if (Test-Path $file) { throw "$file existiert bereits" }
$inner = "/tmp/$name"

Write-Host "Sichere Datenbank nach $file ..."
try {
  Invoke-Compose exec -T $Service sh -c ('pg_dump -U $POSTGRES_USER -d $POSTGRES_DB --format=custom -f ' + $inner + ' && pg_restore --list ' + $inner + ' >/dev/null')
  Invoke-Compose cp "${Service}:$inner" $file
}
finally {
  & docker compose exec -T $Service rm -f $inner
}

$hash = (Get-FileHash -Algorithm SHA256 -Path $file).Hash.ToLowerInvariant()
[System.IO.File]::WriteAllText("$file.sha256", "$hash  $name`n")

Get-ChildItem -Path $BackupDir -Filter 'bidrix-*.dump' -File |
  Sort-Object Name -Descending |
  Select-Object -Skip $Keep |
  ForEach-Object {
    Remove-Item -Force -Path $_.FullName
    Remove-Item -Force -ErrorAction SilentlyContinue -Path "$($_.FullName).sha256"
    Write-Host "Rotation: $($_.Name) entfernt"
  }

Write-Host "Backup fertig ($((Get-Item $file).Length) Bytes)."
Write-Output $file
