# Disposable PostgreSQL 18 cluster helper for local Windows development.
#
# Usage:
#   pwsh scripts/dev-db.ps1 start    # initdb (if missing) and start the cluster
#   pwsh scripts/dev-db.ps1 apply    # test-only auth stub + migrations + reference seed
#   pwsh scripts/dev-db.ps1 reset    # destroy the disposable cluster and rebuild it
#   pwsh scripts/dev-db.ps1 stop     # stop the cluster
#   pwsh scripts/dev-db.ps1 status   # report whether the cluster accepts connections
#
# No Docker and no local Supabase stack. The cluster lives outside the repository, in
# the temp directory by default. This is a fast syntax/API smoke check only; the new
# hosted Supabase project remains the database source of truth.
#
# Override defaults with parameters:
#   -Port 55432
#   -ClusterDir C:\path\to\pgdata
#   -PgBin 'C:\Program Files\PostgreSQL\18\bin'
# Environment fallbacks: RETRO_CHIBI_PG_PORT, RETRO_CHIBI_PG_DATA, PG_BIN.

[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('start', 'apply', 'reset', 'stop', 'status')]
    [string]$Command = 'start',

    [int]$Port = 55432,

    [string]$ClusterDir = '',

    [string]$PgBin = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$PgUser = 'postgres'
$Database = 'retro_chibi'
$PgHostName = '127.0.0.1'

if (-not $ClusterDir -and $env:RETRO_CHIBI_PG_DATA) {
    $ClusterDir = $env:RETRO_CHIBI_PG_DATA
}
if (-not $ClusterDir) {
    $ClusterDir = Join-Path ([System.IO.Path]::GetTempPath()) 'retro-chibi-pg18'
}
if ($env:RETRO_CHIBI_PG_PORT) {
    $Port = [int]$env:RETRO_CHIBI_PG_PORT
}

function Resolve-PgBin {
    param([string]$Configured)

    $candidates = New-Object System.Collections.Generic.List[string]
    if ($Configured) { $candidates.Add($Configured) }
    if ($env:PG_BIN) { $candidates.Add($env:PG_BIN) }

    $pgConfig = Get-Command pg_config -ErrorAction SilentlyContinue
    if ($pgConfig) {
        $candidates.Add((& $pgConfig.Source --bindir).Trim())
    }

    $candidates.Add('C:\Program Files\PostgreSQL\18\bin')
    $candidates.Add('C:\Program Files\PostgreSQL\17\bin')

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path (Join-Path $candidate 'initdb.exe'))) {
            return $candidate
        }
    }

    throw 'PostgreSQL binaries not found. Install PostgreSQL 18 or pass -PgBin / set PG_BIN.'
}

$PgBin = Resolve-PgBin -Configured $PgBin
$InitDb = Join-Path $PgBin 'initdb.exe'
$PgCtl = Join-Path $PgBin 'pg_ctl.exe'
$Psql = Join-Path $PgBin 'psql.exe'
$CreateDb = Join-Path $PgBin 'createdb.exe'
$PgIsReady = Join-Path $PgBin 'pg_isready.exe'

function Test-Ready {
    & $PgIsReady --host $PgHostName --port $Port --quiet *> $null
    return ($LASTEXITCODE -eq 0)
}

function Invoke-Psql {
    param(
        [string]$File,
        [string]$DatabaseName = $Database
    )

    Write-Host "==> $($File.Substring($RepoRoot.Length).TrimStart('\', '/'))"
    & $Psql --host $PgHostName --port $Port --username $PgUser --dbname $DatabaseName `
        --no-password --set ON_ERROR_STOP=1 --file $File
    if ($LASTEXITCODE -ne 0) {
        throw "psql failed for $File"
    }
}

function Start-Db {
    if (-not (Test-Path (Join-Path $ClusterDir 'PG_VERSION'))) {
        Write-Host "==> initdb $ClusterDir"
        New-Item -ItemType Directory -Force -Path $ClusterDir | Out-Null
        & $InitDb --pgdata $ClusterDir --username $PgUser --auth=trust --encoding=UTF8 --no-locale
        if ($LASTEXITCODE -ne 0) {
            throw 'initdb failed.'
        }
    }

    if (-not (Test-Ready)) {
        $logFile = Join-Path $ClusterDir 'server.log'
        Write-Host "==> starting PostgreSQL on ${PgHostName}:$Port"
        $startArgs = @(
            '--pgdata', "`"$ClusterDir`"",
            '--log', "`"$logFile`"",
            '--options', "`"-p $Port -h $PgHostName`"",
            '--wait', 'start'
        )
        # Start pg_ctl detached (no -Wait): pg_ctl/postgres must not keep this script
        # (or a captured CI shell) alive after the server is ready.
        Start-Process -FilePath $PgCtl -ArgumentList $startArgs -WindowStyle Hidden | Out-Null
    }
    else {
        Write-Host "PostgreSQL is already running (${PgHostName}:$Port)"
    }

    $attempt = 0
    while (-not (Test-Ready)) {
        $attempt++
        if ($attempt -ge 30) {
            throw "PostgreSQL did not become ready; see $(Join-Path $ClusterDir 'server.log')"
        }
        Start-Sleep -Milliseconds 500
    }

    $exists = & $Psql --host $PgHostName --port $Port --username $PgUser --dbname postgres `
        --no-password --tuples-only --no-align `
        --command "select 1 from pg_database where datname = '$Database'"
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not inspect the postgres database.'
    }

    $existsText = if ($null -eq $exists) { '' } else { ($exists | Out-String).Trim() }
    if ($existsText -ne '1') {
        Write-Host "==> creating database $Database"
        & $CreateDb --host $PgHostName --port $Port --username $PgUser --owner $PgUser $Database
        if ($LASTEXITCODE -ne 0) {
            throw "createdb failed for $Database"
        }
    }

    Write-Host "PostgreSQL ready: postgresql://${PgUser}@${PgHostName}:$Port/$Database"
}

function Apply-Db {
    if (-not (Test-Ready)) {
        Start-Db
    }

    Invoke-Psql -File (Join-Path $RepoRoot 'supabase\tests\fnd03_local_postgres_setup.sql')

    Get-ChildItem -Path (Join-Path $RepoRoot 'supabase\migrations') -Filter '*.sql' |
        Sort-Object Name |
        ForEach-Object { Invoke-Psql -File $_.FullName }

    Invoke-Psql -File (Join-Path $RepoRoot 'supabase\seed.sql')
    Write-Host 'Database prepared (auth stub, migrations and reference seed).'
}

function Stop-Db {
    if (-not (Test-Path (Join-Path $ClusterDir 'PG_VERSION'))) {
        Write-Host "No cluster at $ClusterDir"
        return
    }

    & $PgCtl --pgdata $ClusterDir status *> $null
    if ($LASTEXITCODE -eq 0) {
        Write-Host "==> stopping PostgreSQL ($ClusterDir)"
        & $PgCtl --pgdata $ClusterDir --mode fast --wait stop
        if ($LASTEXITCODE -ne 0) {
            throw 'pg_ctl stop failed.'
        }
    }
    else {
        Write-Host "PostgreSQL is not running ($ClusterDir)"
    }
}

function Reset-Db {
    $root = [System.IO.Path]::GetPathRoot($ClusterDir)
    if ([string]::IsNullOrWhiteSpace($ClusterDir) -or $ClusterDir -eq $root) {
        throw "Refusing to remove unsafe cluster directory: $ClusterDir"
    }

    Stop-Db
    if (Test-Path $ClusterDir) {
        Write-Host "==> removing disposable cluster $ClusterDir"
        Remove-Item -Recurse -Force -Path $ClusterDir
    }
    Start-Db
    Apply-Db
}

switch ($Command) {
    'start' { Start-Db }
    'apply' { Apply-Db }
    'reset' { Reset-Db }
    'stop' { Stop-Db }
    'status' {
        if (Test-Ready) {
            Write-Host "PostgreSQL ready: postgresql://${PgUser}@${PgHostName}:$Port/$Database"
        }
        else {
            Write-Host "PostgreSQL is not ready (${PgHostName}:$Port)"
            exit 1
        }
    }
}
