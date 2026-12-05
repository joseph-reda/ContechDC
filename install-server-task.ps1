#Requires -RunAsAdministrator
param(
    # The instance's environment file, relative to this folder (".env" is the original instance).
    [string]$EnvFile = ".env",
    # Port the instance listens on.
    [string]$Port = "5173",
    # Scheduled task name; one task per instance.
    [string]$TaskName = "ContecDC"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$startup = Join-Path $root "server-start.ps1"
$powershell = Join-Path $PSHOME "powershell.exe"
if (-not (Test-Path -LiteralPath $powershell)) {
    $powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
}
if (-not (Test-Path -LiteralPath (Join-Path $root $EnvFile))) { throw "Instance environment file is missing: $EnvFile" }

$action = New-ScheduledTaskAction -Execute $powershell -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$startup`" -EnvFile `"$EnvFile`" -Port $Port" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

for ($attempt = 1; $attempt -le 30; $attempt++) {
    Start-Sleep -Seconds 2
    try {
        $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 3
        if ($response.database -eq "sqlite") {
            $config = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/config" -TimeoutSec 3
            Write-Output "$TaskName ($($config.instanceName)) is running on port $Port"
            exit 0
        }
    } catch { }
}
throw "$TaskName did not pass its health check on port $Port. Review the logs folder and the $TaskName scheduled task."
