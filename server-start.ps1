param(
    # The instance's environment file, relative to this folder. ".env" is the
    # original instance; another office uses its own file, e.g. ".env.sodic".
    [string]$EnvFile = ".env",
    # Port this instance listens on. 5173 is the original instance's address.
    [string]$Port = "5173"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

$node = Join-Path $root "runtime\node.exe"
$entry = Join-Path $root "backend\server.js"
$frontend = Join-Path $root "dist\index.html"
$logs = Join-Path $root "logs"
New-Item -ItemType Directory -Path $logs -Force | Out-Null

$envPath = Join-Path $root $EnvFile
if (-not (Test-Path -LiteralPath $envPath)) { throw "Instance environment file is missing: $envPath" }
# One log per instance: site.log for .env, site-sodic.log for .env.sodic.
$instanceKey = ([IO.Path]::GetFileName($EnvFile) -replace '^\.env\.?', '') -replace '[^A-Za-z0-9_-]', '-'
$log = Join-Path $logs ($(if ($instanceKey) { "site-$instanceKey.log" } else { "site.log" }))
# Marks this instance's process so a restart stops only its own previous process.
$marker = "--instance-env=$EnvFile"

if (-not (Test-Path -LiteralPath $node)) { throw "Node runtime is missing: $node" }
if (-not (Test-Path -LiteralPath $entry)) { throw "API entry point is missing: $entry" }
if (-not (Test-Path -LiteralPath $frontend)) { throw "Built frontend is missing: $frontend" }

# One production process serves the API and the built frontend on the instance's port.
$env:NODE_ENV = "production"
$env:HOST = "0.0.0.0"
$env:PORT = $Port
$env:ENV_FILE = $EnvFile

# A previous task can leave a child process behind. Only this instance's process
# is cleared: the same runtime started with the same environment file, or (from
# before instances were marked) a process with no marker at all.
$previous = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.ExecutablePath -ieq $node } |
    Where-Object { $_.CommandLine -like "*$marker" -or $_.CommandLine -notlike "*--instance-env=*" }
foreach ($process in $previous) {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
}
if ($previous) { Start-Sleep -Seconds 2 }

while ($true) {
    if ((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 20MB) {
        Move-Item -LiteralPath $log -Destination (Join-Path $logs ([IO.Path]::GetFileNameWithoutExtension($log) + "-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".log"))
    }
    Add-Content -LiteralPath $log -Value "Starting production server ($EnvFile, port $Port) at $(Get-Date -Format o)"
    try {
        & $node $entry $marker *>> $log
        $code = $LASTEXITCODE
        Add-Content -LiteralPath $log -Value "Server exited with code $code at $(Get-Date -Format o); restarting in 5 seconds"
    } catch {
        Add-Content -LiteralPath $log -Value "Server launch failed at $(Get-Date -Format o): $($_.Exception.Message); restarting in 5 seconds"
    }
    Start-Sleep -Seconds 5
}
