$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$pythonw = Join-Path $root 'web\.venv\Scripts\pythonw.exe'
$run = Join-Path $root 'web\run.py'
if (-not (Test-Path -LiteralPath $pythonw)) {
    throw "Не найдено окружение web\.venv. Сначала выполните инструкцию из README."
}
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop 'Локальная студия.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($lnk)
$shortcut.TargetPath = $pythonw
$shortcut.Arguments = "`"$run`""
$shortcut.WorkingDirectory = Join-Path $root 'web'
$shortcut.Description = 'Локальная студия — текст и картинки на вашем компьютере'
$chrome = Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
if (Test-Path -LiteralPath $chrome) { $shortcut.IconLocation = "$chrome,0" }
$shortcut.Save()
Write-Host "Ярлык создан: $lnk"
