<#
.SYNOPSIS
    Установщик Local Studio для Windows: окружение, ComfyUI, Ollama и все модели.

.DESCRIPTION
    По умолчанию ставит полный набор: Git, Python 3.12, Ollama, Chrome, ComfyUI,
    ComfyUI-GGUF, модели Omni, Noct-Q V4, Krea 2 Noct V4 и Qwen-Image-Edit Rapid-AIO, две текстовые модели Ollama,
    окружение веб-интерфейса, config.json и ярлык на рабочем столе.
    Веса не входят в репозиторий: скрипт скачивает их в ваши папки моделей.
    Повторный запуск безопасен: готовые файлы проверяются по SHA-256 и пропускаются.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\install.ps1
    .\install.ps1 -SkipTextModels -NoLaunch
    .\install.ps1 -ComfyDir 'D:\AI\ComfyUI' -NoLaunch
#>
[CmdletBinding()]
param(
    [string]$ComfyDir = '',
    [string]$WorkspaceDir = '',
    [switch]$SkipApps,
    [switch]$SkipTextModels,
    [switch]$SkipImageModels,
    [switch]$SkipUltraModel,
    [switch]$SkipEditorModel,
    [switch]$NoShortcut,
    [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$LogDir = Join-Path $Root 'logs'
New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
$LogFile = Join-Path $LogDir 'installer.log'
$OllamaUrl = 'http://127.0.0.1:11434'
$TorchIndex = 'https://download.pytorch.org/whl/cu130'
$ComfyRepo = 'https://github.com/Comfy-Org/ComfyUI.git'
$GgufRepo = 'https://github.com/city96/ComfyUI-GGUF.git'
$GgufCommit = '6ea2651e7df66d7585f6ffee804b20e92fb38b8a'

function Write-Log {
    param([string]$Message)
    Add-Content -LiteralPath $LogFile -Value ("[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message) -Encoding UTF8
}
function Write-Step {
    param([string]$Message)
    Write-Host "`n=== $Message ===" -ForegroundColor Cyan
    Write-Log "STEP $Message"
}
function Write-Info {
    param([string]$Message)
    Write-Host "  $Message" -ForegroundColor Gray
    Write-Log "INFO $Message"
}
function Write-Ok {
    param([string]$Message)
    Write-Host "  [OK] $Message" -ForegroundColor Green
    Write-Log "OK $Message"
}
function Write-Warn {
    param([string]$Message)
    Write-Host "  [!] $Message" -ForegroundColor Yellow
    Write-Log "WARN $Message"
}
function Format-Size {
    param([long]$Bytes)
    if ($Bytes -ge 1GB) { return ('{0:n1} ГБ' -f ($Bytes / 1GB)) }
    return ('{0:n0} МБ' -f ($Bytes / 1MB))
}
function Update-ProcessPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$machine;$user"
}
function Invoke-Native {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$ArgList = @(),
        [Parameter(Mandatory = $true)][string]$What
    )
    Write-Log "RUN $FilePath $($ArgList -join ' ')"
    & $FilePath @ArgList
    if ($LASTEXITCODE -ne 0) {
        throw "$What — код возврата $LASTEXITCODE. Подробности выше и в logs\installer.log."
    }
}
function Find-Git {
    $cmd = Get-Command git.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($p in @(
        (Join-Path $env:ProgramFiles 'Git\cmd\git.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Git\cmd\git.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Git\cmd\git.exe')
    )) { if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
    return $null
}
function Find-Python {
    # Некоторые шимы (uv launcher, Store) пишут в stderr и возвращают ненулевой код:
    # это нормальная часть поиска, а не фатальная ошибка установщика.
    $oldPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        foreach ($name in @('python.exe', 'python3.exe')) {
            $cmd = Get-Command $name -ErrorAction SilentlyContinue
            if ($cmd) {
                & $cmd.Source -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)' 2>$null
                if ($LASTEXITCODE -eq 0) { return $cmd.Source }
            }
        }
        $py = Get-Command py.exe -ErrorAction SilentlyContinue
        if ($py) {
            $exe = & $py.Source -3.12 -c 'import sys; print(sys.executable)' 2>$null
            if ($LASTEXITCODE -eq 0 -and $exe) {
                $candidate = ($exe | Select-Object -Last 1).ToString().Trim()
                if (Test-Path -LiteralPath $candidate) { return $candidate }
            }
        }
        foreach ($p in @(
            (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\python.exe'),
            (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'),
            (Join-Path $env:ProgramFiles 'Python312\python.exe')
        )) { if (Test-Path -LiteralPath $p) { return $p } }
        return $null
    } finally {
        $ErrorActionPreference = $oldPreference
    }
}
function Find-Ollama {
    $cmd = Get-Command ollama.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($p in @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'),
        (Join-Path $env:ProgramFiles 'Ollama\ollama.exe')
    )) { if (Test-Path -LiteralPath $p) { return $p } }
    return $null
}
function Find-Chrome {
    foreach ($p in @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
    )) { if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
    $cmd = Get-Command chrome.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}
function Install-WingetPackage {
    param([string]$Id, [string]$DisplayName, [string]$Winget)
    Write-Info "Ставлю $DisplayName через winget (может появиться запрос UAC)…"
    Invoke-Native -FilePath $Winget -ArgList @(
        'install', '--id', $Id, '--exact', '--source', 'winget', '--silent',
        '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'
    ) -What "Установка $DisplayName"
    Update-ProcessPath
}
function Ensure-OllamaServer {
    param([string]$Exe)
    try {
        $null = Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 2
        return
    } catch { }
    Write-Info 'Запускаю Ollama в фоне…'
    Start-Process -FilePath $Exe -ArgumentList 'serve' -WindowStyle Hidden
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 1
        try {
            $null = Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 2
            return
        } catch { }
    }
    throw 'Ollama не ответила на 127.0.0.1:11434 за 60 секунд. Запустите приложение Ollama вручную и повторите.'
}
function Ensure-OllamaAlias {
    param([string]$Exe, [string]$Alias, [string]$Reference, [string]$Label)
    & $Exe show $Alias *> $null
    if ($LASTEXITCODE -eq 0) {
        Write-Ok "$Label уже установлен как $Alias"
        return
    }
    Write-Info "Скачиваю $Label из Hugging Face через Ollama. Это большой файл; при обрыве запустите установщик снова."
    Invoke-Native -FilePath $Exe -ArgList @('pull', $Reference) -What "Загрузка $Label"
    Invoke-Native -FilePath $Exe -ArgList @('cp', $Reference, $Alias) -What "Создание алиаса $Alias"
    & $Exe rm $Reference *> $null
    Write-Ok "$Label готов: $Alias"
}
function Ensure-ComfyModel {
    param([hashtable]$Model)
    $dir = Join-Path $ComfyDir (Join-Path 'models' $Model.Dir)
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $dest = Join-Path $dir $Model.Name
    if (Test-Path -LiteralPath $dest) {
        $item = Get-Item -LiteralPath $dest
        if ($item.Length -ne $Model.Size) {
            throw "Файл $dest уже есть, но его размер $($item.Length) вместо $($Model.Size). Не удаляю чужие файлы автоматически: проверь путь или убери файл вручную."
        }
        Write-Info "Проверяю SHA-256: $($Model.Name) ($(Format-Size $Model.Size))…"
        $hash = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($hash -ne $Model.Sha) {
            throw "SHA-256 не совпал для $dest. Файл повреждён или отличается версия; убери его вручную и перезапусти установщик."
        }
        Write-Ok "$($Model.Name) уже на месте, хэш совпал"
        return
    }
    $part = "$dest.part"
    $have = [long]0
    if (Test-Path -LiteralPath $part) {
        $have = (Get-Item -LiteralPath $part).Length
        if ($have -gt $Model.Size) { throw "Незавершённая загрузка $part больше ожидаемого размера. Удали этот .part и повтори." }
        if ($have -eq $Model.Size) {
            Write-Info "Докачка уже завершена по размеру, проверяю $($Model.Name)…"
        } else {
            Write-Info "Продолжаю прерванную загрузку $($Model.Name) с $(Format-Size $have)."
        }
    }
    if ($have -lt $Model.Size) {
        $driveRoot = [IO.Path]::GetPathRoot($dest)
        $free = (New-Object IO.DriveInfo($driveRoot)).AvailableFreeSpace
        $need = $Model.Size - $have
        if ($free -lt ($need + 1GB)) {
            throw "На диске $driveRoot недостаточно места: нужно $(Format-Size ($need + 1GB)), свободно $(Format-Size $free)."
        }
        Write-Info "Скачиваю $($Model.Name) — $(Format-Size $Model.Size). Прогресс покажет curl; при обрыве можно продолжить."
        & curl.exe -L --fail --retry 8 --retry-delay 3 --retry-all-errors -C - --progress-bar --output $part $Model.Url
        if ($LASTEXITCODE -ne 0) {
            throw "Загрузка $($Model.Name) прервалась (curl код $LASTEXITCODE). Просто запусти установщик снова — .part докачается."
        }
    }
    $actual = (Get-Item -LiteralPath $part).Length
    if ($actual -ne $Model.Size) { throw "Размер загруженного $($Model.Name) — $actual байт, ожидалось $($Model.Size). Запусти установщик ещё раз для докачки." }
    Write-Info "Проверяю SHA-256: $($Model.Name)…"
    $actualHash = (Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $Model.Sha) { throw "SHA-256 скачанного $($Model.Name) не совпал. Файл .part оставлен для диагностики; удали его и повтори." }
    Move-Item -LiteralPath $part -Destination $dest
    Write-Ok "$($Model.Name) скачан и проверен"
}

try {
    Write-Host @'
   __                __   _____ __             __
  / /   ____  _____/ /_ / ___// /_____  __  __/ /____
 / /   / __ \/ ___/ __/\__ \/ __/ __ \/ / / / __/ _ \
/ /___/ /_/ / /__/ /_ ___/ / /_/ /_/ / /_/ / /_/ __/
/_____/\____/\___/\__//____/\__/\____/\__,_/\__/\___/
'@ -ForegroundColor Magenta
    Write-Host 'Установка Local Studio: текст, картинки и модели остаются на этом компьютере.' -ForegroundColor White
    Write-Log 'INSTALL START'
    if ($SkipTextModels -and $SkipImageModels) { throw 'Нечего устанавливать: пропущены и текст, и картинки.' }
    if ($env:OS -ne 'Windows_NT') { throw 'Установщик рассчитан на Windows 10/11.' }
    Update-ProcessPath

    # Читаем существующий config.json, чтобы не сбить выбранные пользователем пути.
    $configPath = Join-Path $Root 'config.json'
    $existing = @{}
    if (Test-Path -LiteralPath $configPath) {
        try { $existing = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $existing = @{} }
    }
    $defaultDocs = [Environment]::GetFolderPath('MyDocuments')
    if ([string]::IsNullOrWhiteSpace($ComfyDir)) {
        if ($existing.comfyui_dir) { $ComfyDir = [string]$existing.comfyui_dir }
        else { $ComfyDir = Join-Path $defaultDocs 'comfy\ComfyUI' }
    }
    $ComfyDir = [IO.Path]::GetFullPath($ComfyDir)
    if ([string]::IsNullOrWhiteSpace($WorkspaceDir) -and $existing.workspace_dir) { $WorkspaceDir = [string]$existing.workspace_dir }

    # 1. Программы
    Write-Step '1/7 · Проверяю программы'
    $gitExe = Find-Git
    $pythonExe = Find-Python
    $ollamaExe = if ($SkipTextModels) { $null } else { Find-Ollama }
    $chromeExe = if ($SkipImageModels) { $null } else { Find-Chrome }
    $missing = @()
    if (-not $gitExe) { $missing += 'Git' }
    if (-not $pythonExe) { $missing += 'Python 3.12' }
    if (-not $SkipTextModels -and -not $ollamaExe) { $missing += 'Ollama' }
    if (-not $SkipImageModels -and -not $chromeExe) { $missing += 'Google Chrome' }
    if ($missing.Count -gt 0) {
        if ($SkipApps) { throw "Не найдены: $($missing -join ', '). Убери -SkipApps или установи их вручную." }
        $winget = (Get-Command winget.exe -ErrorAction SilentlyContinue).Source
        if (-not $winget) { throw "Не найдены: $($missing -join ', '). Автоустановка требует winget (App Installer) из Microsoft Store." }
        if (-not $gitExe) { Install-WingetPackage -Id 'Git.Git' -DisplayName 'Git' -Winget $winget; $gitExe = Find-Git }
        if (-not $pythonExe) { Install-WingetPackage -Id 'Python.Python.3.12' -DisplayName 'Python 3.12' -Winget $winget; $pythonExe = Find-Python }
        if (-not $SkipTextModels -and -not $ollamaExe) { Install-WingetPackage -Id 'Ollama.Ollama' -DisplayName 'Ollama' -Winget $winget; $ollamaExe = Find-Ollama }
        if (-not $SkipImageModels -and -not $chromeExe) { Install-WingetPackage -Id 'Google.Chrome' -DisplayName 'Google Chrome' -Winget $winget; $chromeExe = Find-Chrome }
    }
    if (-not $gitExe) { throw 'Git установлен, но git.exe не найден. Перезапусти PowerShell и повтори.' }
    if (-not $pythonExe) { throw 'Python установлен, но запускаемый Python 3.11+ не найден. Перезапусти PowerShell и повтори.' }
    Write-Ok "Git: $gitExe"
    Write-Ok "Python: $pythonExe"
    if (-not $SkipTextModels) { if (-not $ollamaExe) { throw 'ollama.exe не найден.' }; Write-Ok "Ollama: $ollamaExe" }
    if (-not $SkipImageModels) {
        if (-not $chromeExe) { throw 'Chrome не найден.' }
        Write-Ok "Chrome: $chromeExe"
        $smi = Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue
        if (-not $smi) { throw 'nvidia-smi не найден. Установите актуальный драйвер NVIDIA для вашей видеокарты и повторите.' }
        Write-Ok 'Драйвер NVIDIA найден'
    }

    # 2. Пути и конфиг
    Write-Step '2/7 · Настраиваю пути'
    $comfyPy = Join-Path $ComfyDir '.venv\Scripts\python.exe'
    if ($existing.comfyui_python -and (Test-Path -LiteralPath ([string]$existing.comfyui_python))) { $comfyPy = [string]$existing.comfyui_python }
    $config = [ordered]@{
        comfyui_dir = $ComfyDir
        workspace_dir = $WorkspaceDir
        ollama_exe = if ($ollamaExe) { $ollamaExe } elseif ($existing.ollama_exe) { [string]$existing.ollama_exe } else { '' }
        comfyui_python = $comfyPy
    }
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json), $utf8NoBom)
    Write-Ok "Конфигурация: $configPath"
    Write-Info "ComfyUI: $ComfyDir"
    $comfyDrive = [IO.Path]::GetPathRoot($ComfyDir)
    $freeGb = (New-Object IO.DriveInfo($comfyDrive)).AvailableFreeSpace / 1GB
    $recommended = 20
    if (-not $SkipTextModels -and -not $SkipImageModels) {
        $recommended = 135
        if ($SkipUltraModel) { $recommended -= 20 }
        if ($SkipEditorModel) { $recommended -= 35 }
    }
    if (-not $SkipTextModels -and $SkipImageModels) { $recommended = 30 }
    if ($SkipTextModels -and -not $SkipImageModels) {
        $recommended = 100
        if ($SkipUltraModel) { $recommended -= 20 }
        if ($SkipEditorModel) { $recommended -= 35 }
    }
    if ($freeGb -lt $recommended) {
        Write-Warn "На $comfyDrive свободно $([math]::Round($freeGb,1)) ГБ. Для выбранных режимов рекомендуется минимум около $recommended ГБ с запасом на загрузки и временные файлы."
    } else {
        Write-Ok "Свободно на ${comfyDrive}: $([math]::Round($freeGb,1)) ГБ"
    }

    # 3. Текстовые модели
    if (-not $SkipTextModels) {
        Write-Step '3/7 · Текст: Gemma 4 12B и Qwen3.8 27B через Ollama'
        Ensure-OllamaServer -Exe $ollamaExe
        Ensure-OllamaAlias -Exe $ollamaExe -Alias 'gemma4-uncensored' -Reference 'hf.co/HauhauCS/Gemma4-12B-QAT-Uncensored-HauhauCS-Balanced:Q4_K_M' -Label 'Gemma 4 12B Balanced (Q4_K_M, ~7,6 ГБ)'
        Ensure-OllamaAlias -Exe $ollamaExe -Alias 'qwen38-quality' -Reference 'hf.co/HauhauCS/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF:IQ4_XS' -Label 'Qwen3.8 27B Aggressive (IQ4_XS, ~16 ГБ)'
    } else {
        Write-Step '3/7 · Текстовые модели пропущены (-SkipTextModels)'
    }

    # 4. ComfyUI и загрузчик GGUF
    if (-not $SkipImageModels) {
        Write-Step '4/7 · ComfyUI и поддержка Qwen-Image 2.1'
        if (-not (Test-Path -LiteralPath (Join-Path $ComfyDir 'main.py'))) {
            if (Test-Path -LiteralPath $ComfyDir) {
                $inside = @(Get-ChildItem -LiteralPath $ComfyDir -Force -ErrorAction SilentlyContinue)
                if ($inside.Count -gt 0) { throw "Папка $ComfyDir уже существует, но main.py в ней нет. Укажите другой -ComfyDir или освободите путь." }
            }
            New-Item -ItemType Directory -Path (Split-Path $ComfyDir -Parent) -Force | Out-Null
            Write-Info 'Клонирую официальный ComfyUI…'
            Invoke-Native -FilePath $gitExe -ArgList @('clone', '--depth', '1', $ComfyRepo, $ComfyDir) -What 'Клонирование ComfyUI'
        } else {
            Write-Ok 'ComfyUI уже установлен, использую существующую папку'
        }
        if (-not (Test-Path -LiteralPath $comfyPy)) {
            Write-Info 'Создаю виртуальное окружение ComfyUI…'
            Invoke-Native -FilePath $pythonExe -ArgList @('-m', 'venv', (Join-Path $ComfyDir '.venv')) -What 'Создание окружения ComfyUI'
        } else {
            Write-Ok 'Виртуальное окружение ComfyUI уже есть'
        }
        Invoke-Native -FilePath $comfyPy -ArgList @('-m', 'pip', 'install', '--upgrade', 'pip') -What 'Обновление pip ComfyUI'
        Write-Info 'Устанавливаю PyTorch с CUDA 13.0. Это несколько гигабайт, первый запуск может занять время…'
        Invoke-Native -FilePath $comfyPy -ArgList @('-m', 'pip', 'install', 'torch', 'torchvision', 'torchaudio', '--index-url', $TorchIndex) -What 'Установка PyTorch CUDA'
        Write-Info 'Устанавливаю зависимости ComfyUI…'
        Invoke-Native -FilePath $comfyPy -ArgList @('-m', 'pip', 'install', '-r', (Join-Path $ComfyDir 'requirements.txt')) -What 'Зависимости ComfyUI'

        $ggufDir = Join-Path $ComfyDir 'custom_nodes\ComfyUI-GGUF'
        $patch = Join-Path $Root 'patches\ComfyUI-GGUF-qwen_image21.patch'
        if (-not (Test-Path -LiteralPath $ggufDir)) {
            Write-Info 'Устанавливаю ComfyUI-GGUF…'
            Invoke-Native -FilePath $gitExe -ArgList @('clone', $GgufRepo, $ggufDir) -What 'Клонирование ComfyUI-GGUF'
            Invoke-Native -FilePath $gitExe -ArgList @('-C', $ggufDir, 'checkout', $GgufCommit) -What 'Переключение ComfyUI-GGUF на проверенный коммит'
        } else {
            Write-Ok 'Папка ComfyUI-GGUF уже есть'
        }
        & $gitExe -C $ggufDir apply --reverse --check $patch 2>$null
        if ($LASTEXITCODE -eq 0) {
            Write-Ok 'Патч qwen_image21 уже применён'
        } else {
            Write-Info 'Применяю патч qwen_image21 для ComfyUI-GGUF…'
            Invoke-Native -FilePath $gitExe -ArgList @('-C', $ggufDir, 'apply', '--check', $patch) -What 'Проверка патча ComfyUI-GGUF'
            Invoke-Native -FilePath $gitExe -ArgList @('-C', $ggufDir, 'apply', $patch) -What 'Применение патча ComfyUI-GGUF'
        }
        $ggufReq = Join-Path $ggufDir 'requirements.txt'
        if (Test-Path -LiteralPath $ggufReq) {
            Invoke-Native -FilePath $comfyPy -ArgList @('-m', 'pip', 'install', '-r', $ggufReq) -What 'Зависимости ComfyUI-GGUF'
        }
    } else {
        Write-Step '4/7 · ComfyUI пропущен (-SkipImageModels)'
    }

    # 5. Веса картинок
    if (-not $SkipImageModels) {
        Write-Step '5/7 · Картиночные модели: скачивание и SHA-256'
        $pictureGb = 23.7
        if (-not $SkipUltraModel) { $pictureGb += 19.0 }
        if (-not $SkipEditorModel) { $pictureGb += 28.4 }
        Write-Info ("Файлы для картинок: около {0} ГБ. В репозиторий веса не входят; загрузка идёт с Hugging Face." -f ([math]::Round($pictureGb, 1)))
        $models = @(
            @{ Name = 'qwen3vl_8b_int8_convrot.safetensors'; Dir = 'text_encoders'; Size = [long]9350798360; Sha = '8bfd0f6e12abf2d2d697ecc888e5e90b0d6741d6708f05799f53afa560452e8f'; Url = 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/text_encoders/qwen3vl_8b_int8_convrot.safetensors' },
            @{ Name = 'qwen_image_2.1_vae_bf16.safetensors'; Dir = 'vae'; Size = [long]675509688; Sha = 'bb21f7473051e1ac368515dd3f2e15cd44d7a11748ee8823e1ddca3e4876b7c9'; Url = 'https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/vae/qwen_image_2.1_vae_bf16.safetensors' },
            @{ Name = 'qwen-image-2.1-omni-v0.2-Q5_K_M.gguf'; Dir = 'diffusion_models'; Size = [long]5212543776; Sha = 'c8ec653e716b9207287a4ec59b8293f67640a62f0ff370e7b1dc6ca9f058ad41'; Url = 'https://huggingface.co/chatrlabs/Qwen-Image-2.1-Uncensored-Omni-Quantized/resolve/main/omni_v0.2/qwen-image-2.1-omni-v0.2-Q5_K_M.gguf' },
            @{ Name = 'chatrlabs-omni-turbo-v0.2-8step-fp32.safetensors'; Dir = 'loras'; Size = [long]671150696; Sha = 'cc3ede9ea9c73f37c599a1de3f19406c5a243ea0646a5efe7123d5ae8e8c2aa4'; Url = 'https://huggingface.co/chatrlabs/Qwen-Image-2.1-Uncensored-Omni-Quantized/resolve/main/omni_v0.2/chatrlabs-omni-turbo-v0.2-8step-fp32.safetensors' },
            @{ Name = 'NoctQ_V4_int8_convrot.safetensors'; Dir = 'diffusion_models'; Size = [long]7256784368; Sha = '4d92d5538253ab36e6a73b056cce5f697950f4303cb9e6686a3198d0ea13f9e8'; Url = 'https://huggingface.co/Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1/resolve/main/NoctQ_V4_int8_convrot.safetensors' }
            @{ Name = 'KreaNoct_V4_int8_convrot.safetensors'; Dir = 'diffusion_models'; Size = [long]13492706520; Sha = '03622b92c5631870c40426c0dfd3c98b1db33b662140b1e4000210d62f518e2a'; Url = 'https://huggingface.co/Noctaluna/Krea2-Noct-Uncensored/resolve/main/KreaNoct_V4_int8_convrot.safetensors'; Ultra = $true }
            @{ Name = 'qwen3vl_4b_fp8_scaled.safetensors'; Dir = 'text_encoders'; Size = [long]5242467968; Sha = '54bd5144df0bbc25dd6ccadfcb826b521445a1b06ae5a42570bdd2974ca87094'; Url = 'https://huggingface.co/Comfy-Org/Krea-2/resolve/main/text_encoders/qwen3vl_4b_fp8_scaled.safetensors'; Ultra = $true }
            @{ Name = 'qwen_image_vae.safetensors'; Dir = 'vae'; Size = [long]253806246; Sha = 'a70580f0213e67967ee9c95f05bb400e8fb08307e017a924bf3441223e023d1f'; Url = 'https://huggingface.co/Comfy-Org/Krea-2/resolve/main/vae/qwen_image_vae.safetensors'; Ultra = $true }
            @{ Name = 'Qwen-Rapid-AIO-NSFW-v23.safetensors'; Dir = 'checkpoints'; Size = [long]28431840023; Sha = 'fdb919fc81bea63f13759967fc92c9118142e5c70d4e6795199233a35eefa233'; Url = 'https://huggingface.co/Phr00t/Qwen-Image-Edit-Rapid-AIO/resolve/main/v23/Qwen-Rapid-AIO-NSFW-v23.safetensors'; Editor = $true }
        )
        if ($SkipUltraModel) { $models = @($models | Where-Object { -not $_.Ultra }) }
        if ($SkipEditorModel) { $models = @($models | Where-Object { -not $_.Editor }) }
        foreach ($model in $models) { Ensure-ComfyModel -Model $model }
    } else {
        Write-Step '5/7 · Картиночные модели пропущены (-SkipImageModels)'
    }

    # 6. Веб-интерфейс
    Write-Step '6/7 · Окружение веб-интерфейса'
    $webDir = Join-Path $Root 'web'
    $webPy = Join-Path $webDir '.venv\Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $webPy)) {
        Write-Info 'Создаю web\.venv…'
        Invoke-Native -FilePath $pythonExe -ArgList @('-m', 'venv', (Join-Path $webDir '.venv')) -What 'Создание окружения веб-интерфейса'
    } else {
        Write-Ok 'Окружение web\.venv уже есть'
    }
    Invoke-Native -FilePath $webPy -ArgList @('-m', 'pip', 'install', '--upgrade', 'pip') -What 'Обновление pip веб-интерфейса'
    Invoke-Native -FilePath $webPy -ArgList @('-m', 'pip', 'install', '-r', (Join-Path $webDir 'requirements.txt')) -What 'Зависимости веб-интерфейса'

    # 7. Ярлык и запуск
    Write-Step '7/7 · Ярлык и запуск'
    if (-not $NoShortcut) {
        & (Join-Path $Root 'scripts\create_shortcut.ps1')
    } else {
        Write-Info 'Ярлык не создаю (-NoShortcut)'
    }
    if (-not $NoLaunch) {
        $pythonw = Join-Path $webDir '.venv\Scripts\pythonw.exe'
        Start-Process -FilePath $pythonw -ArgumentList "`"$(Join-Path $webDir 'run.py')`"" -WorkingDirectory $webDir
        Write-Ok 'Local Studio запускается. Откроется отдельное окно Chrome.'
    } else {
        Write-Info 'Автозапуск отключён (-NoLaunch)'
    }
    Write-Host "`nГОТОВО! Local Studio установлена в $Root" -ForegroundColor Green
    Write-Host "Конфигурация: $configPath" -ForegroundColor Gray
    if (-not $NoShortcut) { Write-Host 'Ярлык «Локальная студия» — на рабочем столе.' -ForegroundColor Gray }
    Write-Host 'Веса моделей лежат отдельно от репозитория и в GitHub не отправлялись.' -ForegroundColor Gray
    Write-Host 'Лог установки: logs\installer.log' -ForegroundColor DarkGray
    Write-Log 'INSTALL SUCCESS'
    exit 0
} catch {
    Write-Host "`n[ОШИБКА] $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Исправьте причину и запустите install.ps1 снова — уже скачанное и установленное будет переиспользовано.' -ForegroundColor Yellow
    Write-Log "ERROR $($_.Exception.Message)"
    exit 1
}
