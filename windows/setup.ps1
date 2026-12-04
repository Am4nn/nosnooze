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
# A built-in camera powered down while idle can fail to wake, drop off the bus and leave the alarm without it.
Invoke-Step 'Keep USB devices such as the camera powered: powercfg /setacvalueindex and /setdcvalueindex SCHEME_CURRENT SUB_USB USBSELECTIVESUSPEND 0' {
    powercfg /setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0
    powercfg /setdcvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0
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
