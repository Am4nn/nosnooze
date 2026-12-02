# One-time setup, run from an elevated PowerShell. Prints each change before it makes it.
#requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

function Invoke-Step($description, $action) {
    Write-Host $description
    & $action
}

Invoke-Step 'Do not ask for a password when the laptop wakes (plugged in): powercfg /setacvalueindex SCHEME_CURRENT SUB_NONE CONSOLELOCK 0' {
    powercfg /setacvalueindex SCHEME_CURRENT SUB_NONE CONSOLELOCK 0
}
Invoke-Step 'Allow scheduled tasks to wake the laptop (plugged in): powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1' {
    powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP RTCWAKE 1
}
Invoke-Step 'Keep running when the lid is closed (plugged in): powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0' {
    powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
}
Invoke-Step 'Apply the power plan: powercfg /setactive SCHEME_CURRENT' {
    powercfg /setactive SCHEME_CURRENT
}

$target = Join-Path $PSScriptRoot 'NoSnooze.exe'
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), (Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs'))) {
    $path = Join-Path $folder 'NoSnooze.lnk'
    Invoke-Step "Create shortcut $path" {
        $link = $shell.CreateShortcut($path)
        $link.TargetPath = $target
        $link.WorkingDirectory = $PSScriptRoot
        $link.Save()
    }
}
