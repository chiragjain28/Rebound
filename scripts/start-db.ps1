# ==============================================================================
# Start Local PostgreSQL Database Server
# ==============================================================================
$pgsqlDir = "$env:LOCALAPPDATA\Programs\pgsql"
$binDir = "$pgsqlDir\bin"
$dataDir = "$pgsqlDir\data"
$logFile = "$pgsqlDir\server.log"

if (-not (Test-Path "$binDir\pg_ctl.exe") -or -not (Test-Path "$binDir\postgres.exe")) {
    Write-Error "PostgreSQL binaries not found at $binDir"
    exit 1
}

# Check if PostgreSQL is already running cleanly on port 5432
$listenConn = Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue
if ($listenConn) {
    Write-Host "✅ PostgreSQL is already running on port 5432." -ForegroundColor Green
    exit 0
}

# Remove stale postmaster.pid only if pg_ctl confirms no server is running
& "$binDir\pg_ctl.exe" -D "$dataDir" status *> $null
if ($LASTEXITCODE -ne 0 -and (Test-Path "$dataDir\postmaster.pid")) {
    Remove-Item "$dataDir\postmaster.pid" -Force
}

Write-Host "🚀 Starting local PostgreSQL database..." -ForegroundColor Cyan
# Launch in a hidden isolated console so Ctrl+C in the parent terminal never kills PostgreSQL
$proc = Start-Process -FilePath "$binDir\pg_ctl.exe" `
    -ArgumentList "-D `"$dataDir`" -l `"$logFile`" -w start" `
    -WindowStyle Hidden `
    -Wait `
    -PassThru

if ($proc.ExitCode -ne 0) {
    Write-Error "❌ PostgreSQL failed to start (exit $($proc.ExitCode)). Check log file: $logFile"
    exit 1
}

$listenConn = Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue
if ($listenConn) {
    Write-Host "✅ PostgreSQL local database server started successfully on port 5432!" -ForegroundColor Green
} else {
    Write-Error "⚠️ PostgreSQL started but is not listening on port 5432. Check log file: $logFile"
    exit 1
}
