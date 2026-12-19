# ==============================================================================
# Sync Live VPS PostgreSQL (rebound_prod) -> Local Windows PostgreSQL (rebound_local)
# Uses plain SQL dump + psql.exe (avoids pg_restore.exe App Control blocks).
# Usage:
#   npm run db:sync-prod
#   .\scripts\sync-prod-to-local.ps1 -VpsHost root@200.97.179.41
#   .\scripts\sync-prod-to-local.ps1 -SqlPath .\rebound_prod.sql
# ==============================================================================
param(
    [string]$VpsHost = "root@200.97.179.41",
    [string]$RemoteRepoDir = "/opt/rebound/Rebound",
    [string]$LocalDb = "rebound_local",
    [string]$SqlPath = ""
)

$ErrorActionPreference = "Stop"

$pgsqlBin = "$env:LOCALAPPDATA\Programs\pgsql\bin"
$psqlExe = "$pgsqlBin\psql.exe"

if (-not (Test-Path $psqlExe)) {
    Write-Error "psql.exe not found under $pgsqlBin"
    exit 1
}

# 1. Ensure local PostgreSQL server is running on port 5432
& "$PSScriptRoot\start-db.ps1"
if ($LASTEXITCODE -ne 0) {
    exit 1
}

$downloadedTempSql = $false
$localSql = $SqlPath

if (-not $localSql) {
    $localSql = Join-Path $env:TEMP "rebound_prod_sync.sql"
    $remoteSql = "/tmp/rebound_prod_sync.sql"

    Write-Host ">>> [1/3] Dumping live production DB (plain SQL) from $VpsHost ..." -ForegroundColor Cyan
    $remoteCmd = "cd $RemoteRepoDir && set -a && [ -f .env ] && . ./.env; set +a && docker exec rebound-postgres pg_dump -U `"`${POSTGRES_USER:-rebound}`" --no-owner --no-acl --encoding=UTF8 -F p `"`${POSTGRES_DB:-rebound_prod}`" > $remoteSql"
    & ssh $VpsHost $remoteCmd
    if ($LASTEXITCODE -ne 0) {
        Write-Error "SSH pg_dump failed. Check VPS connection or SSH credentials."
        exit 1
    }

    Write-Host ">>> [2/3] Downloading production SQL dump to Windows ($localSql) ..." -ForegroundColor Cyan
    & scp "${VpsHost}:${remoteSql}" $localSql
    $scpExit = $LASTEXITCODE
    & ssh $VpsHost "rm -f $remoteSql" *> $null
    if ($scpExit -ne 0 -or -not (Test-Path $localSql) -or (Get-Item $localSql).Length -eq 0) {
        Write-Error "SCP download failed or returned empty file."
        exit 1
    }
    $downloadedTempSql = $true
} elseif (-not (Test-Path $localSql)) {
    Write-Error "SQL dump file not found: $localSql"
    exit 1
}

Write-Host ">>> [3/3] Resetting local '$LocalDb' schema and restoring via psql.exe ..." -ForegroundColor Cyan
$env:PGPASSWORD = "postgres"
$env:PGCLIENTENCODING = "UTF8"

# Ensure database exists and disconnect any idle local clients before resetting public schema
$terminateSql = @"
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE datname = '$LocalDb' AND pid <> pg_backend_pid();
"@
$terminateSql | & $psqlExe -h localhost -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 *> $null

$dbExists = ("SELECT 1 FROM pg_database WHERE datname = '$LocalDb';" | & $psqlExe -h localhost -p 5432 -U postgres -d postgres -tA 2>$null)
if (-not ($dbExists -match "1")) {
    "CREATE DATABASE `"$LocalDb`";" | & $psqlExe -h localhost -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 | Out-Null
}

$resetSql = @"
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
"@
$resetSql | & $psqlExe -h localhost -p 5432 -U postgres -d $LocalDb -v ON_ERROR_STOP=1 | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to reset local schema on '$LocalDb'."
    exit 1
}

# PostgreSQL 16.10+ pg_dump adds \restrict / \unrestrict meta-commands that older 16.x psql rejects;
# strip only those top/bottom guard lines cleanly using UTF-8 without BOM.
$cleanedSql = Join-Path $env:TEMP "rebound_prod_sync_clean.sql"
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$reader = New-Object System.IO.StreamReader($localSql, $utf8NoBom)
$writer = New-Object System.IO.StreamWriter($cleanedSql, $false, $utf8NoBom)
try {
    while ($null -ne ($line = $reader.ReadLine())) {
        if ($line -match '^\\(un)?restrict\s+') { continue }
        $writer.WriteLine($line)
    }
} finally {
    $reader.Close()
    $writer.Close()
}

try {
    & $psqlExe -h localhost -p 5432 -U postgres -d $LocalDb -v ON_ERROR_STOP=1 -f $cleanedSql | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Error "psql restore failed with exit code $LASTEXITCODE."
        exit 1
    }
} finally {
    Remove-Item $cleanedSql -Force -ErrorAction SilentlyContinue
}

Write-Host "`n✅ Production DB synced cleanly into local PostgreSQL ($LocalDb)!" -ForegroundColor Green

$verifySql = @"
SELECT
  (SELECT COUNT(*) FROM "Customer") AS customers,
  (SELECT COALESCE(SUM("currentCreditDue"), 0)::numeric(12,2) FROM "Customer" WHERE "currentCreditDue" > 0) AS total_credit_due,
  (SELECT COUNT(*) FROM "MenuItem" WHERE "isActive" = true) AS active_menu_items,
  (SELECT COUNT(*) FROM "Table") AS floor_tables,
  (SELECT COUNT(*) FROM "Visit") AS visits,
  (SELECT COUNT(*) FROM "LegacySession") AS legacy_sessions,
  (SELECT string_agg(username || ' (' || role || ')', ', ' ORDER BY id) FROM "Staff") AS staff;
"@
$verifySql | & $psqlExe -h localhost -p 5432 -U postgres -d $LocalDb

if ($downloadedTempSql -and (Test-Path $localSql)) {
    Remove-Item $localSql -Force -ErrorAction SilentlyContinue
}
