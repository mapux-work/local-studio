# Local Studio · Локальная студия

Личный локальный генератор текста и изображений для Windows: нецензурированные open-weight
модели через **Ollama** и **ComfyUI**, симпатичный чат в Chrome и никаких облачных API.
Промпты, загруженные файлы и результаты остаются на компьютере.

> **В репозитории только исходники харнесса.** Весов моделей здесь нет и быть не должно:
> они большие, у каждой своя лицензия. Ниже — ссылки и команды, как скачать их отдельно.

![Текстовый чат и живая карточка движков](web/screenshots/ui-quality-toggle.png)

![Режим «Максимум» для картинок](web/screenshots/ui-image-max-toggle.png)

![Режим «Ультра»: Krea 2 Noct V4, портрет 1536×2048](web/screenshots/ui-krea-ultra.png)

![Режим «Редактор»: Qwen-Image-Edit для правки фотографии](web/screenshots/ui-qwen-editor.png)

## Возможности

- **Текст:** два режима с переключателем и синхронизированной карточкой «Движки» внизу слева.
  - **Быстрее — Gemma 4 12B Uncensored Balanced**, Q4_K_M: ~30+ токенов/с на RTX 3060,
    контекст 32K. Быстрая универсальная модель с vision.
  - **Умнее — Qwen3.8 27B Uncensored Aggressive**, IQ4_XS + MTP: ~4 токена/с, контекст 16K.
    Заметно более сильная модель; после простоя загружается ~30 секунд. Часть слоёв идёт
    на CPU/RAM, поэтому это режим «подождать ради качества».
- **Картинки:** четыре режима с фактическими подписями моделей в истории и под промптом.
  - **Быстрее — Qwen-Image 2.1 Uncensored Omni v0.2** от ChatR Labs: GGUF Q5_K_M + Turbo
    LoRA, 8 шагов, CFG 1, около минуты на 1024×1024.
  - **Максимум — Noct-Q V4 Uncensored Realism**: INT8 ConvRot, 25 шагов, CFG 3,
    euler/simple, официальный негативный промпт. Сильный фотореализм и следование промпту;
    1024×1024 с нуля ~1,5 минуты, портрет 1024×1536 ~2,5 минуты, редактирование ~2 минуты
    на RTX 3060 12 ГБ.
  - **Ультра — Krea 2 Noct V4 Uncensored Realism** от Noctaluna: отдельная модель на базе
    Krea 2 Turbo, INT8 ConvRot 12,6 ГБ, 16 шагов, CFG 1, euler/simple. Живой
    фотореализм, естественный свет, кожа и плёночная фотографика. Пресеты автоматически
    поднимаются до высокого разрешения: квадрат 1536×1536, портрет 1536×2048, пейзаж
    2048×1536. На RTX 3060 12 ГБ: квадрат ~2 минуты, портрет ~3 минуты с русским
    промптом. **Только генерация с нуля** — для правки фото используйте «Редактор»
    или при желании «Быстрее».
  - **Редактор — Qwen-Image-Edit 2511 Uncensored Rapid-AIO NSFW v23** от Phr00t:
    специализированная instruction-based правка фотографии, а не Realism-мердж.
    Единый checkpoint 28,4 ГБ с CLIP/VAE и вшитыми Lightning/NSFW LoRA; 8 шагов,
    CFG 1, euler_ancestral/beta. Заменяет объект, убирает или добавляет детали,
    стараясь сохранить сцену. При прикреплении фото в любом картиночном режиме студия
    сама переключает «Редактор». Работает только по фото; для рисования с нуля не
    предназначен. На RTX 3060: около 90 с генерации и ~110 с весь путь с русским
    промптом и переводом.
- **Чат:** потоковый ответ, Markdown и блоки кода, копирование, «Ещё вариант», «Стоп» с
  сохранением фрагмента, история в локальной SQLite, настройки температуры и длины ответа.
- **Файлы:** скрепка, drag-and-drop или локальный путь прямо в сообщении. TXT/MD/код/JSON/
  CSV/YAML, PDF с текстовым слоем, DOCX, XLSX, PPTX, изображения для vision.
- **Редактирование картинок:** прикрепите одно изображение — включится «Редактор»
  Qwen-Image-Edit; напишите, что заменить, убрать или добавить. Omni Turbo тоже умеет
  править, Ultra — только генерирует с нуля, Noct-Q Max — художественный вариант с
  собственным стилем.
  Референс загружается в ComfyUI через HTTP API, оригинал пользователя не меняется.
- **Русский ввод для картинок:** Gemma автоматически переводит и обогащает запрос в
  подробный английский промпт; исходный текст и итоговый промпт сохраняются.
- **Только localhost:** приложение слушает `127.0.0.1:8788`, наружу ничего не отправляет
  и не требует облачных ключей.
- **Голос, музыка, видео и полная очистка:** отдельные вкладки «Голос» (Qwen3-TTS 1.7B
  VoiceDesign на GPU BF16, русский и ещё 9 языков), «Музыка» (ACE-Step 1.5 XL SFT BF16,
  50 шагов CFG 7, стиль + текст песни, русский вокал, MP3) и «Видео» (**MiniMax H3**,
  community-финтюн 10Eros-Max Turbo Hybrid Beta5 GGUF Q4_K_M: видео **и синхронный
  стереозвук**, 1024×576, 24 fps). Длительность выбирается вверху вкладки: **5 / 10 / 15 с**
  одним проходом H3 или **30 с** длинным роликом из трёх связанных планов с продолжением
  от последнего кадра и плавной склейкой. В шапке истории — кнопка «Очистить всё» с подтверждением:
  удаляет все чаты всех вкладок, вложения и сгенерированные медиа.
- **Удобная история:** логотип, «Новый чат» и карточка «Движки» закреплены. При любой
  длине истории прокручивается только список сессий; активный чат автоматически
  показывается в видимой области.

Проверялось на Windows 11, NVIDIA RTX 3060 12 ГБ, 32 ГБ RAM, Chrome 159. Другие карты
Ampere и новее с достаточным объёмом VRAM тоже подойдут; на 8–10 ГБ понадобятся меньший
контекст или более компактные кванты. CPU-режим возможен, но медленный.

## Структура

```text
local-studio/
├── install.ps1                # автоматическая установка приложений, окружения и моделей
├── scripts/
│   ├── studio.py              # CLI: text / image / status / free
│   └── create_shortcut.ps1    # ярлык на рабочем столе Windows
├── web/
│   ├── app.py                 # FastAPI: чаты, SSE, вложения, картинки
│   ├── run.py                 # запуск сервера и окна Chrome
│   ├── requirements.txt
│   ├── static/                # HTML/CSS/JS без CDN и сборщиков
│   └── screenshots/
├── patches/                   # патч поддержки qwen_image21 для ComfyUI-GGUF
├── integrations/dsh/SKILL.md  # шаблон навыка для DeepSeek Harness
├── config.example.json
├── LICENSE                    # MIT только для кода
└── .gitignore
```

## Быстрая установка одним скриптом

На чистом Windows 10/11 x64 с уже установленным драйвером NVIDIA:

```powershell
git clone https://github.com/mapux-work/local-studio.git
cd local-studio
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Можно и без Git: **Code → Download ZIP** на GitHub, распаковать и выполнить ту же команду
в PowerShell из распакованной папки (`cd <путь к папке>`).

Установщик по умолчанию делает всё сам:

1. Проверяет Windows, `nvidia-smi` и свободное место. При необходимости через `winget`
   ставит **Git, Python 3.12, Ollama, Google Chrome** (Windows может спросить UAC).
2. Если ComfyUI ещё нет, клонирует официальный репозиторий в
   `Документы\comfy\ComfyUI`, создаёт `.venv`, ставит **PyTorch с CUDA 13.0** и
   зависимости ComfyUI. Уже существующую установку по этому пути использует повторно.
3. Ставит закреплённый **ComfyUI-GGUF** и применяет патч `qwen_image21`.
4. Через Ollama скачивает **Gemma 4 12B Balanced Q4_K_M** (~7,6 ГБ) и
   **Qwen3.8 27B Aggressive IQ4_XS** (~16 ГБ), создаёт алиасы `gemma4-uncensored`
   и `qwen38-quality`.
5. Скачивает с Hugging Face девять файлов для картинок (~71,1 ГБ): для Omni/Noct-Q —
   text encoder 8,7 ГБ и VAE 0,64 ГБ, Omni GGUF 4,9 ГБ, Turbo LoRA 0,64 ГБ, Noct-Q V4
   6,8 ГБ; для Krea Ultra — модель 12,6 ГБ, отдельный энкодер 4,9 ГБ и VAE 0,24 ГБ;
   для «Редактора» — Qwen-Image-Edit Rapid-AIO NSFW v23 одним checkpoint 28,4 ГБ.
   Каждый файл проверяется по **SHA-256**; прерванная загрузка продолжается с `.part`.
6. Создаёт `web\.venv`, ставит Python-зависимости, пишет `config.json`, делает ярлык
   **«Локальная студия»** на рабочем столе и запускает приложение в Chrome.

**Что нужно заранее:** интернет, свободное место на диске (около **135 ГБ** с запасом для
полного набора; сами веса — примерно 95 ГБ), установленный драйвер NVIDIA. Видеокарта
желательно уровня RTX 3060 12 ГБ или мощнее. Модели не скачиваются из репозитория: их
получает сам установщик прямо с Hugging Face. Лицензии моделей остаются их условиями.

Полезные параметры (все необязательные):

| Параметр | Что делает |
|---|---|
| `-ComfyDir 'D:\AI\ComfyUI'` | использовать или установить ComfyUI в другую папку |
| `-WorkspaceDir 'D:\Projects'` | где CLI по умолчанию разрешает результаты DSH |
| `-SkipApps` | не ставить недостающие программы через `winget` |
| `-SkipTextModels` | не ставить Ollama и две текстовые модели |
| `-SkipImageModels` | не ставить ComfyUI и картиночные модели |
| `-SkipUltraModel` | не скачивать Krea 2 Noct V4 Ultra (~19 ГБ); остальные картиночные режимы останутся |
| `-SkipEditorModel` | не скачивать Qwen-Image-Edit Rapid-AIO для «Редактора» (~28,4 ГБ) |
| `-NoShortcut` | не создавать ярлык на рабочем столе |
| `-NoLaunch` | не запускать интерфейс после установки |

Например, только один профиль и без автозапуска:

```powershell
.\install.ps1 -SkipImageModels -NoLaunch  # только текст и веб-интерфейс
.\install.ps1 -SkipTextModels -NoLaunch   # только картинки и веб-интерфейс
```

В режиме «только картинки» Ollama и Gemma не ставятся: запрос уйдёт модели как есть,
без автоматического перевода и обогащения промпта; для лучшего результата пишите
подробный английский промпт.
Полный набор устанавливает всё необходимое для всех режимов.

Установка идёт долго: десятки гигабайт загрузок и сборка окружений. Прогресс виден в
консоли, лог — `logs\installer.log`. Скрипт идемпотентен: повторный запуск проверяет
хэши готовых файлов и не скачивает их заново. Ошибка с чужим существующим файлом
останавливает установку, ничего из ваших данных не удаляется.

## Ручная установка (если не хотите установщик)

1. **Windows 10/11 x64**, NVIDIA GPU с драйвером (рекомендуется ≥12 ГБ VRAM), Python 3.12+.
2. **Ollama для Windows** — [ollama.com/download](https://ollama.com/download/windows).
   После установки команда `ollama` должна быть доступна в PATH.
3. **ComfyUI** с виртуальным окружением `.venv`. Можно взять Desktop/portable/manual с
   [comfy.org](https://www.comfy.org/download) или [GitHub](https://github.com/Comfy-Org/ComfyUI).
   Харнесс ожидает `main.py` и `.venv\Scripts\python.exe` внутри папки ComfyUI.
4. **Google Chrome** для окна приложения.
5. Скачайте этот репозиторий, например:

```powershell
git clone https://github.com/mapux-work/local-studio.git
cd local-studio
```

## Настройка путей

Скопируйте `config.example.json` в `config.json` и поправьте пути. `config.json` уже в
`.gitignore` — локальные пути и имена пользователя в репозиторий не попадут.

```json
{
  "comfyui_dir": "D:\\AI\\ComfyUI",
  "workspace_dir": "",
  "ollama_exe": "",
  "comfyui_python": ""
}
```

| Ключ | Переменная окружения | По умолчанию |
|---|---|---|
| `comfyui_dir` | `LOCAL_STUDIO_COMFY_DIR` | `%USERPROFILE%\Documents\comfy\ComfyUI` |
| `workspace_dir` | `LOCAL_STUDIO_WORKSPACE` | родительская папка репозитория |
| `ollama_exe` | `LOCAL_STUDIO_OLLAMA_EXE` | `%LOCALAPPDATA%\Programs\Ollama\ollama.exe`, затем `ollama` из PATH |
| `comfyui_python` | `LOCAL_STUDIO_COMFY_PY` | `<comfyui_dir>\.venv\Scripts\python.exe` |
| — | `LOCAL_STUDIO_COMFY_URL` | `http://127.0.0.1:8188` |
| — | `LOCAL_STUDIO_OLLAMA_URL` | `http://127.0.0.1:11434` |

Переменные окружения имеют приоритет над `config.json`. Порт веб-интерфейса фиксирован:
`127.0.0.1:8788`. Скрипт `studio.py` при необходимости сам запускает Ollama и ComfyUI.

## Окружение веб-интерфейса

Из корня репозитория:

```powershell
python -m venv web\.venv
web\.venv\Scripts\python.exe -m pip install -r web\requirements.txt
```

Запуск:

```powershell
web\.venv\Scripts\python.exe web\run.py
```

Лаунчер проверит `http://127.0.0.1:8788`, при необходимости стартует `uvicorn` в фоне и
откроет Chrome в режиме приложения с отдельным профилем `web\data\chrome-profile`.
Если Chrome не смог стартовать дочерним процессом, используется shell-открытие URL.

Создать ярлык на рабочем столе:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\create_shortcut.ps1
```

## Модели: скачать отдельно

Модели не входят в репозиторий. Можно поставить обе текстовые и все четыре картиночные; недоступные
режимы интерфейс пометит и заблокирует.

### Текст · Ollama

**Быстрая Gemma 4 12B** — [HauhauCS/Gemma4-12B-QAT-Uncensored-HauhauCS-Balanced](https://huggingface.co/HauhauCS/Gemma4-12B-QAT-Uncensored-HauhauCS-Balanced):

```powershell
ollama pull hf.co/HauhauCS/Gemma4-12B-QAT-Uncensored-HauhauCS-Balanced:Q4_K_M
ollama cp hf.co/HauhauCS/Gemma4-12B-QAT-Uncensored-HauhauCS-Balanced:Q4_K_M gemma4-uncensored
ollama rm hf.co/HauhauCS/Gemma4-12B-QAT-Uncensored-HauhauCS-Balanced:Q4_K_M
```

**Умная Qwen3.8 27B** — [HauhauCS/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF](https://huggingface.co/HauhauCS/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF), около 15 ГБ + vision-проектор:

```powershell
ollama pull hf.co/HauhauCS/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF:IQ4_XS
ollama cp hf.co/HauhauCS/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF:IQ4_XS qwen38-quality
ollama rm hf.co/HauhauCS/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF:IQ4_XS
```

Алиасы `gemma4-uncensored` и `qwen38-quality` ожидаются кодом. Если хотите только одну
модель — ставьте Gemma для быстрого старта или Qwen для качества; интерфейс покажет
недоступную строку приглушённой.

### Картинки · ComfyUI

Общие для Omni и Noct-Q файлы положите в `ComfyUI\models`:

| Файл | Папка | Откуда |
|---|---|---|
| `qwen3vl_8b_int8_convrot.safetensors` | `text_encoders\` | [Comfy-Org/Qwen-Image-2.1](https://huggingface.co/Comfy-Org/Qwen-Image-2.1/tree/main/text_encoders) |
| `qwen_image_2.1_vae_bf16.safetensors` | `vae\` | [Comfy-Org/Qwen-Image-2.1](https://huggingface.co/Comfy-Org/Qwen-Image-2.1/tree/main/vae) |

**Быстрее — Omni v0.2 Turbo:**

| Файл | Папка | Источник |
|---|---|---|
| `qwen-image-2.1-omni-v0.2-Q5_K_M.gguf` | `diffusion_models\` | [chatrlabs/Qwen-Image-2.1-Uncensored-Omni-Quantized](https://huggingface.co/chatrlabs/Qwen-Image-2.1-Uncensored-Omni-Quantized/tree/main/omni_v0.2) |
| `chatrlabs-omni-turbo-v0.2-8step-fp32.safetensors` | `loras\` | тот же репозиторий, `omni_v0.2` |

Для GGUF нужен загрузчик [city96/ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF).
Проверенный коммит и патч архитектуры `qwen_image21`:

```powershell
$comfy = '<путь к ComfyUI>'
git clone https://github.com/city96/ComfyUI-GGUF "$comfy\custom_nodes\ComfyUI-GGUF"
git -C "$comfy\custom_nodes\ComfyUI-GGUF" checkout 6ea2651e7df66d7585f6ffee804b20e92fb38b8a
git -C "$comfy\custom_nodes\ComfyUI-GGUF" apply "$PWD\patches\ComfyUI-GGUF-qwen_image21.patch"
& "$comfy\.venv\Scripts\python.exe" -m pip install -r "$comfy\custom_nodes\ComfyUI-GGUF\requirements.txt"
```

Без патча загрузчик city96 ругается `Unexpected architecture type ... 'qwen_image21'`.

**Максимум — Noct-Q V4 Uncensored Realism:**

| Файл | Папка | Источник |
|---|---|---|
| `NoctQ_V4_int8_convrot.safetensors` | `diffusion_models\` | [Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1](https://huggingface.co/Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1) |

Noct-Q использует обычный `UNETLoader` ComfyUI и не требует Turbo LoRA или кастомных нод.
После добавления файлов перезапустите ComfyUI, если он уже был открыт.

**Ультра — Krea 2 Noct V4 Uncensored Realism:**

| Файл | Папка | Источник |
|---|---|---|
| `KreaNoct_V4_int8_convrot.safetensors` | `diffusion_models\` | [Noctaluna/Krea2-Noct-Uncensored](https://huggingface.co/Noctaluna/Krea2-Noct-Uncensored), 12,6 ГБ |
| `qwen3vl_4b_fp8_scaled.safetensors` | `text_encoders\` | [Comfy-Org/Krea-2](https://huggingface.co/Comfy-Org/Krea-2/tree/main/text_encoders), 4,9 ГБ |
| `qwen_image_vae.safetensors` | `vae\` | [Comfy-Org/Krea-2](https://huggingface.co/Comfy-Org/Krea-2/tree/main/vae), 0,24 ГБ |

У Krea отдельные энкодер и VAE — не путайте их с файлами Qwen-Image 2.1. Модель работает
на стандартных нодах ComfyUI 0.43: `UNETLoader`, `CLIPLoader` с типом `krea2`,
`CLIPTextEncode`, `ConditioningZeroOut`, `KSampler`, `VAELoader`. LoRA, GGUF-патч и
отдельный энкодер для неё не нужны. Автор рекомендует 8 шагов, а для кистей и мелкого
текста — 12–16; здесь по умолчанию выбран более детальный вариант 16 шагов, CFG 1,
euler, simple. Только текст-в-картинку.

**Редактор — Qwen-Image-Edit 2511 Uncensored Rapid-AIO NSFW v23:**

| Файл | Папка | Источник |
|---|---|---|
| `Qwen-Rapid-AIO-NSFW-v23.safetensors` | `checkpoints\` | [Phr00t/Qwen-Image-Edit-Rapid-AIO](https://huggingface.co/Phr00t/Qwen-Image-Edit-Rapid-AIO/tree/main/v23), 28,4 ГБ |

Единый checkpoint с встроенными CLIP и VAE: загружается стандартным `CheckpointLoaderSimple`.
Это специализированный редактор на основе Qwen-Image-Edit-2511 с вшитыми Lightning/NSFW
LoRA, а не T2I-мердж. Настройки: 8 шагов, CFG 1, euler_ancestral/beta, около1 МП по
пропорциям исходника. В вебе просто прикрепите фото — «Редактор» включится сам.
В CLI обязателен `--engine editor --init-image '<фото>'`; без фото режим отклоняется.
Файл большой, поэтому на 12 ГБ часть его выгружается в RAM и генерация занимает больше
времени, чем Turbo.

## Как пользоваться

Откройте ярлык **«Локальная студия»**. Слева — история чатов и живая карточка «Движки»:
она показывает модели текущей вкладки (две текстовые или четыре картиночные), подсвечивает выбранную и позволяет переключить
режим кликом по строке. Те же переключатели есть вверху справа.

- **Текст:** пишите как в обычном чате. `Enter` — отправить, `Shift+Enter` — новая строка.
  Короткий ответ Gemma/Qwen можно получить прямо в ленте; для артефакта через DSH используйте
  CLI с `--output-dir`.
- **Картинки без фото:** опишите словами по-русски в режиме «Быстрее», «Максимум» или
  «Ультра». «Ультра» рисует только с нуля в повышенном разрешении (1536×1536, 1536×2048
  или 2048×1536).
- **Правка фото:** прикрепите изображение скрепкой или перетащите — студия автоматически
  включит «Редактор» на Qwen-Image-Edit. Напишите, что заменить, убрать или добавить;
  исходный файл не меняется. Выбрать «Ультра» при прикреплённом фото нельзя: режим
  рисует только с нуля. Готовый PNG можно открыть на весь экран и скачать.
- **Файлы:** скрепка, перетаскивание или локальный путь в сообщении. Путь с пробелами
  заключайте в кавычки/бэктики или вставляйте отдельной строкой, можно с `@` в начале.
  В быстром текстовом режиме лимит извлечённого текста 18K символов на файл / 36K всего;
  в «Умнее» — 12K / 18K из-за контекста 16K. Сам файл — до 50 МБ (документ до 25 МБ).
  PDF без текстового слоя (сканы) не OCR-ится; старый `.doc` не поддерживается.
- **VRAM:** одновременно держится только одна текстовая модель; перед картинкой обе
  выгружаются, перед текстом освобождается ComfyUI. Во время генерации переключатели
  заблокированы. `studio.py free` освобождает всё вручную.
- **Данные приложения:** `web\data\studio.db`, `uploads\`, `images\`; логи — `logs\`.
  Всё это в `.gitignore`. Приватные результаты не коммитьте и не выкладывайте.

## CLI и DSH

```powershell
$py = '<путь к репозиторию>\web\.venv\Scripts\python.exe'
$studio = '<путь к репозиторию>\scripts\studio.py'
& $py $studio status
& $py $studio text --prompt 'Привет!' --max-tokens 256
& $py $studio text --model qwen38-quality --num-ctx 16384 --temperature 0.7 --top-p 0.8 --top-k 20 --repeat-penalty 1.0 --prompt 'Сложный вопрос'
& $py $studio image --prompt 'A cozy lighthouse library, photorealistic' --output-dir 'C:\my-project\images'
& $py $studio image --engine max --prompt 'A photorealistic portrait of a fictional adult woman...' --width 1024 --height 1536 --output-dir 'C:\my-project\images'
& $py $studio image --engine max --prompt 'Change the background to...' --init-image 'C:\photos\input.png' --auto-size --output-dir 'C:\my-project\images'
& $py $studio image --engine ultra --prompt 'An amateur phone photograph of a fictional adult woman in a cafe...' --width 1536 --height 2048 --output-dir 'C:\my-project\images'
& $py $studio image --engine editor --prompt 'Replace the cat with an adult woman sitting in the same cardboard box...' --init-image 'C:\photos\pet.jpg' --auto-size --output-dir 'C:\my-project\images'
```

`--engine turbo` (по умолчанию) — Omni v0.2; `--engine max` — Noct-Q V4; `--engine ultra`
— Krea 2 Noct V4, по умолчанию 16 шагов, CFG 1, euler/simple, только с нуля. `--engine editor`
— Qwen-Image-Edit Rapid-AIO NSFW v23, только правка с `--init-image`, 8 шагов, CFG 1,
euler_ancestral/beta. В CLI
размер для Ultra указывается явно (`--width 1536 --height 2048`); веб-интерфейс сам
поднимает базовые пресеты ×1,5 с ограничением стороны до 2048 px. `--init-image` с
`--engine ultra` намеренно отклоняется. `--think` у
текстовых моделей включает режим размышлений (медленнее). Для подключения к DSH
скопируйте и адаптируйте [шаблон навыка](integrations/dsh/SKILL.md).

## Голос, музыка и видео

Эти режимы работают в интерфейсе и CLI. Для чистой установки им нужны дополнительные
компоненты (автоматический установщик пока покрывает текст и картинки). Замеры ниже —
реальный RTX 3060 12 ГБ, 32 ГБ RAM, Windows.

- **Голос:** `python -m venv media\voice\.venv`, затем
  `media\voice\.venv\Scripts\python.exe -m pip install -r requirements-voice.txt`.
  Модель `Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign` скачается при первом запуске в
  `media\voice\hf-cache`. Для GPU замените CPU-сборку PyTorch:
  `pip install --force-reinstall --no-deps torch==2.11.0 torchaudio==2.11.0 --index-url https://download.pytorch.org/whl/cu130`.
  На GPU BF16 загрузка ~12 с, синтез русской фразы 9 с занял ~34 с; звук WAV 24 кГц.
  Можно описать тембр, эмоцию и темп; клон голоса не требуется.
- **Музыка (основной режим):** ACE-Step 1.5 XL SFT BF16, полноразмерная модель качества.
  `acestep_v1.5_xl_sft_bf16.safetensors` (9 974 719 930 Б, SHA-256
  `3c05ae26…ecf3ce`) в `models\diffusion_models\`; `qwen_0.6b_ace15.safetensors`
  (1 191 588 248 Б) и `qwen_1.7b_ace15.safetensors` (3 708 523 360 Б) в
  `models\text_encoders\`; `ace_1.5_vae.safetensors` (337 431 732 Б) в `models\vae\`.
  Все SHA-256 сверены. DualCLIPLoader type `ace`, ModelSamplingAuraFlow shift 3,
  KSampler euler_ancestral/simple, 50 шагов, CFG 7, MP3 V0 48 кГц через ffmpeg.
  Реальный тест: русская рок-баллада 30 с сгенерирована за 32 с; локальный Whisper
  распознал практически весь текст без подсказок. Поддерживаются длинные песни,
  инструментал без текста, стили и языки. Старый Turbo AIO и скрипт `media_music.py`
  оставлены как быстрый черновик.
- **Видео (основной режим):** MiniMax H3 · 10Eros-Max Turbo Hybrid Beta5 GGUF Q4_K_M.
  Это не Wan: omni-модель H3 генерирует видео и синхронный звук в одном проходе.
  - `10Eros-Max-Turbo-Beta5-Q4_K_M.gguf` — 11 564 277 504 Б, SHA-256
    `9401f854…fb5723`, в `models\diffusion_models\`, загрузчик `UnetLoaderGGUF`.
  - `qwen3vl_32b_minimax_h3-Q4_K_M.gguf` — 14 576 977 960 Б, SHA-256 `ccfaa8d7…3ba5121`,
    в `models\text_encoders\`, `CLIPLoaderGGUF` type `wan`.
  - `minimax_h3_video_vae_fp16.safetensors` — 5 207 808 557 Б, SHA-256 `88539d72…b7e0e1`,
    и `minimax_h3_audio_vae_fp32.safetensors` — 605 254 869 Б, SHA-256 `83043bf3…a893d3c4`,
    в `models\vae\`. Аудио-VAE обязательно FP32, не FP16/BF16.
  - Граф: `MiniMaxH3ImageToVideo` → `MiniMaxH3SigmaShift` 12/3 → `BasicGuider` →
    `SamplerCustomAdvanced`, res_multistep/simple, 8 шагов, 24 fps, 124–362 кадров сетки
    17k+5 → `VAEDecode` + `VAEDecodeAudio` → `CreateVideo`/`SaveVideo` MP4 H.264/AAC.
    Верхняя панель во вкладке «Видео» даёт длительность 5, 10, 15 или 30 с; выбор хранится
    в `localStorage`. 5→124 кадра (5,17 с), 10→243 (10,125 с), 15→362 (15,083 с).
    Один проход H3 свыше362 кадров не поддерживается.
  - **Длинный режим 30 с:** `media_video_h3.py` автоматически режет задачу на три плана
    по243 кадра. Первый идёт с нуля; перед вторым и третьим ffmpeg извлекает последний
    кадр готового ролика, `LoadImage` подаёт его в `MiniMaxH3ImageToVideo.first_frame`,
    а к промпту добавляется инструкция прямого продолжения без сброса сцены. Голос,
    внешность, одежда, свет и камера удерживаются первым кадром. Готовые планы лежат
    в `_tmp\h3-parts-*` до успеха; итог собирается `xfade` (видео, dissolved fade 0,2 с)
    и `acrossfade` (стереозвук), перекодируется в H.264 CRF18 + AAC192k и получает
    фактические длительность/кадры через `ffprobe`. При ошибке уже сгенерированные
    части сохраняются в `_tmp`, но не выдаются за готовый ролик.
  - Замер: 1024×576, 124 кадра (5,17 с), 8 шагов — **660 с (11 мин)** с холодной
    загрузкой; пик около 9,8 ГБ VRAM, температура до72 °C. Все 32 ГБ RAM почти заняты,
    активен файл подкачки; это нормально для 12 ГБ карты, но требует закрыть тяжёлые
    приложения. GPU-ускорение attention не включалось.
  - **Реальный длинный тест 30 с:** «прогулка под дождём», 1024×576, 8 шагов, 3 плана×243
    кадра. Контрольный кадр каждого продолжения подавался как первый кадр следующего;
    финальная склейка прошла через `xfade+acrossfade`. Результат: 720 кадров, 30,000 с,
    H.264 High + AAC LC stereo 32 кГц, 9,53 МиБ, средний звук −15,3 dB, пик −0,4 dB;
    `ffprobe -count_frames` прочитал все 720 кадров, чёрных провалов и пауз >0,2 с нет.
    Визуально сохранены героиня, каштановый боб, зелёное пальто, шарф, дождливая улица и
    свет; мимика естественно меняется от спокойной улыбки к смеху. В длинном ролике
    Whisper услышал только Music (фоновая музыка/атмосфера), явной речи там нет —
    диалог в длинном режиме не гарантируется. Короткий тест 5 с русскую речь сохранил.
    Время: план 1 ≈33 мин холодной, план 2 ≈32,9 мин, план 3 ≈31,8 мин; всего ≈1 ч40 мин
    на RTX 3060. Пик VRAM около 8–10 ГБ, температура до 73 °C, подкачка до 23,5 ГБ.
    Для продолжения используется `studio.upload_comfy_image()` (HTTP upload), а не
    прямая запись в `ComfyUI\input`. При сбое после готовой части помогает
    `--resume-dir <_tmp\h3-parts-...> --seed <исходный>`: части проверяются и
    переиспользуются. Это пригодилось в первом прогоне и позволило не генерировать
    первый план заново. В UI длительности имеют ориентиры: 5 с ≈11 мин, 10 с ≈33 мин,
    15 с ≈45–50 мин (не измерялось отдельно), 30 с ≈1 ч40 мин.
  - Другой тест через API Студии: 640×384, 4 шага — 205 с. H3 реально озвучил русскую
    фразу «Привет, бро! Это уже совсем другой уровень»; локальный Whisper распознал её
    дословно. Аудио 32 кГц stereo AAC, видео H.264, без искусственной подклейки.
  - Модель сообщества на базе MiniMax H3, NSFW-capable. Лицензия MiniMax H3 Community
    License и условия исходных моделей; перед распространением/коммерцией проверяйте их.
    Старый Wan-режим остался как черновик в `media_video.py`, но интерфейс его не вызывает.

CLI-обёртки: `scripts\media_voice.py`, `scripts\media_music_xl.py` (рабочий XL),
`scripts\media_video_h3.py` (рабочий H3); старые `media_music.py` и `media_video.py` —
турбо-черновики. Личные результаты хранятся только в `web\data\media\` и не входят в git.

## Лицензии и ограничения

- **Код этого репозитория:** MIT, см. [LICENSE](LICENSE).
- **Веса моделей не распространяются здесь.** Gemma и её производные — под лицензией Gemma;
  Qwen3.8/Noct-Q/ChatR Omni — под Apache-2.0 или Qwen Research License в зависимости от
  артефакта; Krea 2 Noct — производная Krea 2 под Krea 2 Community License (модель
  нельзя продавать, проверьте условия для своего использования); ComfyUI, Ollama,
  ComfyUI-GGUF — под своими лицензиями. Qwen-Image-Edit Rapid-AIO — community-сборка
  Phr00t на базе Qwen-Image-Edit-2511 (в карточке указана Apache-2.0); проверяйте условия
  базовой модели и сторонних LoRA. Сверяйтесь с условиями перед использованием, особенно
  коммерческим: Qwen Research и Noct-Q допускают личное
  некоммерческое использование.
- Это **uncensored** community-модели: у них ослаблены собственные отказы. Харнесс не
  добавляет контент-фильтров. Ответственность за запросы, результаты и их использование
  лежит на пользователе. Не используйте для незаконного контента, сексуализированных
  изображений несовершеннолетних, неконсенсуальных интимных подделок реальных людей,
  травли или обмана.
- Сервер слушает только `127.0.0.1` и не имеет аутентификации. Не выставляйте порт
  `8788` в интернет. Загруженные файлы и история хранятся локально; при передаче
  компьютера другим лицам удалите `web\data\` и `logs\`.
- Качество и скорость зависят от драйвера, кванта и объёма памяти. Приведённые цифры —
  замеры на RTX 3060 12 ГБ, а не гарантия на любой конфигурации.
