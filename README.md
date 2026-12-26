# Local Studio · Локальная студия

Личный локальный генератор текста и изображений для Windows: нецензурированные open-weight
модели через **Ollama** и **ComfyUI**, симпатичный чат в Chrome и никаких облачных API.
Промпты, загруженные файлы и результаты остаются на компьютере.

> **В репозитории только исходники харнесса.** Весов моделей здесь нет и быть не должно:
> они большие, у каждой своя лицензия. Ниже — ссылки и команды, как скачать их отдельно.

![Текстовый чат и живая карточка движков](web/screenshots/ui-quality-toggle.png)

![Режим «Максимум» для картинок](web/screenshots/ui-image-max-toggle.png)

## Возможности

- **Текст:** два режима с переключателем и синхронизированной карточкой «Движки» внизу слева.
  - **Быстрее — Gemma 4 12B Uncensored Balanced**, Q4_K_M: ~30+ токенов/с на RTX 3060,
    контекст 32K. Быстрая универсальная модель с vision.
  - **Умнее — Qwen3.8 27B Uncensored Aggressive**, IQ4_XS + MTP: ~4 токена/с, контекст 16K.
    Заметно более сильная модель; после простоя загружается ~30 секунд. Часть слоёв идёт
    на CPU/RAM, поэтому это режим «подождать ради качества».
- **Картинки:** два режима.
  - **Быстрее — Qwen-Image 2.1 Uncensored Omni v0.2** от ChatR Labs: GGUF Q5_K_M + Turbo
    LoRA, 8 шагов, CFG 1, около минуты на 1024×1024.
  - **Максимум — Noct-Q V4 Uncensored Realism**: INT8 ConvRot, 25 шагов, CFG 3,
    euler/simple, официальный негативный промпт. Сильный фотореализм и следование промпту;
    1024×1024 с нуля ~1,5 минуты, портрет 1024×1536 ~2,5 минуты, редактирование ~2 минуты
    на RTX 3060 12 ГБ.
- **Чат:** потоковый ответ, Markdown и блоки кода, копирование, «Ещё вариант», «Стоп» с
  сохранением фрагмента, история в локальной SQLite, настройки температуры и длины ответа.
- **Файлы:** скрепка, drag-and-drop или локальный путь прямо в сообщении. TXT/MD/код/JSON/
  CSV/YAML, PDF с текстовым слоем, DOCX, XLSX, PPTX, изображения для vision.
- **Редактирование картинок:** прикрепите одно изображение и напишите, что изменить.
  Референс загружается в ComfyUI через HTTP API, оригинал пользователя не меняется.
- **Русский ввод для картинок:** Gemma автоматически переводит и обогащает запрос в
  подробный английский промпт; исходный текст и итоговый промпт сохраняются.
- **Только localhost:** приложение слушает `127.0.0.1:8788`, наружу ничего не отправляет
  и не требует облачных ключей.

Проверялось на Windows 11, NVIDIA RTX 3060 12 ГБ, 32 ГБ RAM, Chrome 159. Другие карты
Ampere и новее с достаточным объёмом VRAM тоже подойдут; на 8–10 ГБ понадобятся меньший
контекст или более компактные кванты. CPU-режим возможен, но медленный.

## Структура

```text
local-studio/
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

## Что нужно установить отдельно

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

Модели не входят в репозиторий. Можно поставить обе текстовые и обе картиночные; недоступные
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

Общие для обоих режимов файлы положите в `ComfyUI\models`:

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

## Как пользоваться

Откройте ярлык **«Локальная студия»**. Слева — история чатов и живая карточка «Движки»:
она показывает две модели текущей вкладки, подсвечивает выбранную и позволяет переключить
режим кликом по строке. Те же переключатели есть вверху справа.

- **Текст:** пишите как в обычном чате. `Enter` — отправить, `Shift+Enter` — новая строка.
  Короткий ответ Gemma/Qwen можно получить прямо в ленте; для артефакта через DSH используйте
  CLI с `--output-dir`.
- **Картинки:** опишите словами по-русски; для редактирования прикрепите изображение
  скрепкой или перетащите. Готовый PNG можно открыть на весь экран и скачать.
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
```

`--engine turbo` (по умолчанию) — Omni v0.2; `--engine max` — Noct-Q V4. `--think` у
текстовых моделей включает режим размышлений (медленнее). Для подключения к DSH
скопируйте и адаптируйте [шаблон навыка](integrations/dsh/SKILL.md).

## Лицензии и ограничения

- **Код этого репозитория:** MIT, см. [LICENSE](LICENSE).
- **Веса моделей не распространяются здесь.** Gemma и её производные — под лицензией Gemma;
  Qwen3.8/Noct-Q/ChatR Omni — под Apache-2.0 или Qwen Research License в зависимости от
  артефакта; ComfyUI, Ollama, ComfyUI-GGUF — под своими лицензиями. Проверяйте условия
  перед использованием, особенно коммерческим: Qwen Research и Noct-Q допускают личное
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
