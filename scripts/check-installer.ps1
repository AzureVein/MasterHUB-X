# Installs the application, checks the result and uninstalls it. It changes the system, so it is meant for the release workflow.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'

$folder = Join-Path $env:ProgramFiles 'MasterHUB X'
if (Test-Path $folder) { throw "MasterHUB X is already installed in $folder." }

$install = Start-Process $Installer '/S' -PassThru -Wait
if ($install.ExitCode -ne 0) { throw "The installer failed with code $($install.ExitCode)." }
foreach ($file in 'masterhub-x-app.exe', 'hardware-transport-windows.exe', 'LICENSE.txt', 'THIRD-PARTY-LICENSES.txt', 'uninstall.exe') {
    if (-not (Test-Path (Join-Path $folder $file))) { throw "$file is missing after the installation." }
}

# A running application must not prevent an update or leave files behind.
$app = Start-Process (Join-Path $folder 'masterhub-x-app.exe') '--background' -PassThru
Start-Sleep 10
if ($app.HasExited) { throw 'The installed application does not start.' }
$update = Start-Process $Installer '/S' -PassThru -Wait
if ($update.ExitCode -ne 0) { throw "The update failed with code $($update.ExitCode)." }

Start-Process (Join-Path $folder 'masterhub-x-app.exe') '--background'
Start-Sleep 10
Start-Process (Join-Path $folder 'uninstall.exe') '/S' -Wait
# The uninstaller continues in a copy of itself.
for ($attempt = 0; (Test-Path $folder) -and $attempt -lt 30; $attempt++) { Start-Sleep 1 }
if (Test-Path $folder) { throw "Left after uninstalling: $((Get-ChildItem $folder).Name -join ', ')" }
Write-Output 'Installation, update and uninstallation work.'
