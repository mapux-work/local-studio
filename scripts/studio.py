#!/usr/bin/env python3
"""Локальная студия: нецензурированный текст через Ollama и картинки через ComfyUI.

Скрипт ничего не знает о конкретном пользовательском запросе: агент DSH передаёт
ему промпт и смысловую папку активного проекта. Модели и серверы живут отдельно
от воркспейса; результаты сохраняются только в проект, который указал агент.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
import uuid
from datetime import datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


STUDIO_DIR = Path(__file__).resolve().parents[1]


def _load_config() -> dict:
    """Необязательный config.json рядом с README (не коммитится)."""
    path = STUDIO_DIR / "config.json"
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


CONFIG = _load_config()


def _configured_path(env_name: str, config_key: str, default: Path) -> Path:
    raw = os.environ.get(env_name) or CONFIG.get(config_key)
    return Path(os.path.expandvars(os.path.expanduser(str(raw)))) if raw else default


WORKSPACE_ROOT = _configured_path("LOCAL_STUDIO_WORKSPACE", "workspace_dir", STUDIO_DIR.parent)
LOG_DIR = STUDIO_DIR / "logs"
LOG_DIR.mkdir(exist_ok=True)

COMFY_DIR = _configured_path(
    "LOCAL_STUDIO_COMFY_DIR", "comfyui_dir",
    Path(os.environ.get("USERPROFILE", str(Path.home()))) / "Documents" / "comfy" / "ComfyUI",
)
COMFY_PY = _configured_path(
    "LOCAL_STUDIO_COMFY_PY", "comfyui_python", COMFY_DIR / ".venv" / "Scripts" / "python.exe",
)
COMFY_URL = os.environ.get("LOCAL_STUDIO_COMFY_URL", "http://127.0.0.1:8188").rstrip("/")

_default_ollama = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe"
if not _default_ollama.is_file():
    _found_ollama = shutil.which("ollama")
    if _found_ollama:
        _default_ollama = Path(_found_ollama)
OLLAMA_EXE = _configured_path("LOCAL_STUDIO_OLLAMA_EXE", "ollama_exe", _default_ollama)
OLLAMA_URL = os.environ.get("LOCAL_STUDIO_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_MODEL = "gemma4-uncensored"

OMNI_MODEL_GGUF = "qwen-image-2.1-omni-v0.2-Q5_K_M.gguf"
OMNI_MODEL_INT8 = "qwen-image-2.1-omni-v0.2-INT8-ConvRot-comfy.safetensors"
NOCT_MODEL = "NoctQ_V4_int8_convrot.safetensors"
NOCT_NEGATIVE = ("artifacts, gpt-image, washed-out colors, low quality, low resolution, AI slop, "
                 "deviantart, sloppy lines, rough sketch, blurry, indistinct, missing fingers, "
                 "badly drawn hands, wrong number of fingers")
KREA_MODEL = "KreaNoct_V4_int8_convrot.safetensors"
KREA_ENCODER = "qwen3vl_4b_fp8_scaled.safetensors"
KREA_VAE = "qwen_image_vae.safetensors"
EDITOR_MODEL = "Qwen-Rapid-AIO-NSFW-v23.safetensors"
TURBO_LORA = "chatrlabs-omni-turbo-v0.2-8step-fp32.safetensors"
TEXT_ENCODER = "qwen3vl_8b_int8_convrot.safetensors"
VAE_FILE = "qwen_image_2.1_vae_bf16.safetensors"

CREATE_NO_WINDOW = 0x08000000


def now_local() -> datetime:
    return datetime.now().astimezone()


def log_event(event: str, **fields) -> None:
    entry = {"ts": now_local().isoformat(timespec="seconds"), "event": event, **fields}
    with (LOG_DIR / "studio.log").open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")


def emit(obj) -> None:
    if isinstance(obj, str):
        sys.stdout.write(obj)
        if not obj.endswith("\n"):
            sys.stdout.write("\n")
    else:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False, indent=2) + "\n")


def http_json(method: str, url: str, payload=None, timeout: float = 30.0):
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = Request(url, data=data, headers=headers, method=method)
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
    except HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")[:2000]
        raise RuntimeError(f"HTTP {exc.code} от {url}: {body}") from exc
    except URLError as exc:
        raise ConnectionError(f"Нет соединения с {url}: {exc.reason}") from exc
    if not raw:
        return None
    text = raw.decode("utf-8", "replace")
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def service_ok(url: str, timeout: float = 2.0) -> bool:
    try:
        with urlopen(url, timeout=timeout) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def slugify(text: str, max_len: int = 48) -> str:
    value = text.strip().lower()
    value = re.sub(r"[^\w]+", "-", value, flags=re.UNICODE).replace("_", "-")
    value = re.sub(r"-{2,}", "-", value).strip("-")
    return value[:max_len].rstrip("-") or "результат"


def read_prompt(args) -> str:
    if getattr(args, "prompt_file", None):
        raw = Path(args.prompt_file).read_bytes()
        for enc in ("utf-8-sig", "cp1251"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            raise SystemExit("Не удалось прочитать промпт в UTF-8 или CP1251")
    else:
        text = getattr(args, "prompt", None) or ""
    text = text.strip()
    if not text:
        raise SystemExit("Пустой промпт: передай --prompt-file или --prompt")
    return text


def resolve_output_dir(raw: str | None) -> Path | None:
    if not raw:
        return None
    target = Path(raw).expanduser().resolve()
    root = WORKSPACE_ROOT.resolve()
    if target != root and root not in target.parents:
        raise SystemExit(
            f"Папка результата должна находиться внутри воркспейса {root}; получено: {target}"
        )
    target.mkdir(parents=True, exist_ok=True)
    return target


def unique_output(directory: Path, stem: str, suffix: str) -> Path:
    candidate = directory / f"{stem}{suffix}"
    n = 2
    while candidate.exists():
        candidate = directory / f"{stem}-{n}{suffix}"
        n += 1
    return candidate


def output_stem(slug: str) -> str:
    return f"{now_local().strftime('%Y%m%d-%H%M%S')}-{slug}"


# --------------------------------------------------------------------------- #
#                              Ollama / текст                                 #
# --------------------------------------------------------------------------- #


def ensure_ollama() -> None:
    if service_ok(f"{OLLAMA_URL}/api/version", 1.5):
        return
    if not OLLAMA_EXE.exists():
        raise RuntimeError(f"Ollama не установлен: нет {OLLAMA_EXE}")
    log_path = LOG_DIR / "ollama-service.log"
    with log_path.open("ab") as log:
        subprocess.Popen(
            [str(OLLAMA_EXE), "serve"],
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            creationflags=CREATE_NO_WINDOW,
            close_fds=True,
        )
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if service_ok(f"{OLLAMA_URL}/api/version", 1.5):
            return
        time.sleep(0.7)
    raise RuntimeError("Ollama не поднялся за 45 секунд; смотри logs/ollama-service.log")


def unload_ollama(timeout: float = 45.0, keep_model: str | None = None) -> bool:
    """Выгрузить из памяти все текстовые модели Ollama, кроме keep_model (если указана)."""
    if not service_ok(f"{OLLAMA_URL}/api/version", 1.0):
        return False
    try:
        ps = http_json("GET", f"{OLLAMA_URL}/api/ps", timeout=10) or {}
        keep_norm = (keep_model or "").split(":")[0]
        for item in ps.get("models", []):
            name = item.get("name") or item.get("model")
            if not name or (keep_norm and name.split(":")[0] == keep_norm):
                continue
            http_json("POST", f"{OLLAMA_URL}/api/generate", {"model": name, "keep_alive": 0}, timeout=30)
    except Exception as exc:
        log_event("ollama_unload_error", error=str(exc))
        return False
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            ps = http_json("GET", f"{OLLAMA_URL}/api/ps", timeout=5) or {}
            names = [m.get("name") or m.get("model") for m in ps.get("models", [])]
            if not any(n and (not keep_norm or n.split(":")[0] != keep_norm) for n in names):
                return True
        except Exception:
            return True
        time.sleep(0.8)
    log_event("ollama_unload_timeout")
    return False


def unload_comfy(timeout: float = 20.0) -> bool:
    """Попросить ComfyUI освободить VRAM, не останавливая сервер."""
    if not service_ok(f"{COMFY_URL}/system_stats", 1.0):
        return False
    try:
        http_json(
            "POST",
            f"{COMFY_URL}/free",
            {"unload_models": True, "free_memory": True},
            timeout=15,
        )
    except Exception as exc:
        log_event("comfy_free_error", error=str(exc))
        return False
    return True


def cmd_text(args) -> int:
    prompt = read_prompt(args)
    out_dir = resolve_output_dir(args.output_dir)
    unload_comfy()
    ensure_ollama()
    unload_ollama(90, args.model)
    options = {
        "num_ctx": args.num_ctx,
        "num_predict": args.max_tokens,
        "temperature": args.temperature,
        "top_p": args.top_p,
        "top_k": args.top_k,
        "repeat_penalty": args.repeat_penalty,
    }
    payload = {
        "model": args.model,
        "messages": [{"role": "user", "content": prompt}],
        "stream": False,
        "think": bool(args.think),
        "options": options,
        "keep_alive": args.keep_alive,
    }
    started = time.monotonic()
    response = http_json("POST", f"{OLLAMA_URL}/api/chat", payload, timeout=args.timeout)
    wall = round(time.monotonic() - started, 3)
    if not isinstance(response, dict) or "message" not in response:
        raise RuntimeError(f"Неожиданный ответ Ollama: {str(response)[:800]}")
    text = response["message"].get("content", "")
    if not text.strip():
        raise RuntimeError("Ollama вернул пустой текст")
    eval_count = int(response.get("eval_count") or 0)
    eval_ns = int(response.get("eval_duration") or 0)
    tok_s = round(eval_count / (eval_ns / 1e9), 2) if eval_count and eval_ns else None
    result = {
        "ok": True,
        "kind": "text",
        "model": response.get("model", args.model),
        "chars": len(text),
        "tokens": eval_count,
        "tokens_per_sec": tok_s,
        "wall_sec": wall,
        "load_sec": round(int(response.get("load_duration") or 0) / 1e9, 3),
        "done_reason": response.get("done_reason"),
    }
    if out_dir is not None and not args.no_save:
        slug = slugify(args.title or (args.slug_from or "локальный текст"))
        path = unique_output(out_dir, output_stem(slug), ".md")
        path.write_text(text.rstrip() + "\n", encoding="utf-8", newline="\n")
        result["path"] = str(path)
        log_event("text", path=str(path), chars=len(text), tokens=eval_count,
                  tokens_per_sec=tok_s, wall_sec=wall, load_sec=result["load_sec"])
        emit(result)
    else:
        log_event("text_inline", chars=len(text), tokens=eval_count,
                  tokens_per_sec=tok_s, wall_sec=wall, load_sec=result["load_sec"])
        emit(text.rstrip())
    return 0


# --------------------------------------------------------------------------- #
#                             ComfyUI / картинки                              #
# --------------------------------------------------------------------------- #


def ensure_comfy() -> None:
    if service_ok(f"{COMFY_URL}/system_stats", 2.0):
        return
    if not COMFY_PY.exists() or not (COMFY_DIR / "main.py").exists():
        raise RuntimeError(f"Не найдена установка ComfyUI в {COMFY_DIR}")
    log_path = LOG_DIR / "comfy-server.log"
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    with log_path.open("ab") as log:
        proc = subprocess.Popen(
            [str(COMFY_PY), "main.py", "--listen", "127.0.0.1", "--port", "8188"],
            cwd=str(COMFY_DIR),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            creationflags=CREATE_NO_WINDOW,
            close_fds=True,
        )
    log_event("comfy_start", pid=proc.pid)
    deadline = time.monotonic() + 240
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            tail = ""
            try:
                tail = log_path.read_text(encoding="utf-8", errors="replace")[-2500:]
            except Exception:
                pass
            raise RuntimeError(f"ComfyUI завершился при старте (код {proc.returncode}).\n{tail}")
        if service_ok(f"{COMFY_URL}/system_stats", 2.0):
            return
        time.sleep(1.5)
    raise RuntimeError("ComfyUI не ответил за 240 секунд; смотри logs/comfy-server.log")


def check_image_dependencies(backend: str, engine: str = "turbo") -> None:
    if engine == "editor":
        model_path = COMFY_DIR / "models" / "checkpoints" / EDITOR_MODEL
        if not model_path.is_file():
            raise RuntimeError(f"Не хватает файла для режима «Редактор»: {model_path}")
        return
    if engine == "ultra":
        expected = {
            COMFY_DIR / "models" / "diffusion_models" / KREA_MODEL: f"модель ultra ({KREA_MODEL})",
            COMFY_DIR / "models" / "text_encoders" / KREA_ENCODER: "энкодер Krea 2 Qwen3-VL 4B FP8",
            COMFY_DIR / "models" / "vae" / KREA_VAE: "VAE Krea 2 qwen_image_vae",
        }
        missing = [f"{label}: {path}" for path, label in expected.items() if not path.is_file()]
        if missing:
            raise RuntimeError("Не хватает файлов для режима «Ультра»:\n" + "\n".join(missing))
        return
    if engine == "max":
        model_file = NOCT_MODEL
    else:
        model_file = OMNI_MODEL_GGUF if backend == "gguf" else OMNI_MODEL_INT8
    expected = {
        COMFY_DIR / "models" / "diffusion_models" / model_file: f"модель {engine} ({model_file})",
        COMFY_DIR / "models" / "text_encoders" / TEXT_ENCODER: "текстовый энкодер Qwen3-VL",
        COMFY_DIR / "models" / "vae" / VAE_FILE: "VAE Qwen-Image 2.1",
    }
    if engine != "max":
        expected[COMFY_DIR / "models" / "loras" / TURBO_LORA] = "Turbo LoRA на 8 шагов"
    missing = [f"{label}: {path}" for path, label in expected.items() if not path.is_file()]
    if missing:
        raise RuntimeError("Не хватает файлов для генерации:\n" + "\n".join(missing))


def model_chain(backend: str, use_turbo: bool, lora_loader: str, width: int, height: int,
                engine: str = "turbo") -> tuple[dict, str]:
    """Вернуть узлы модели и id последнего MODEL-узла."""
    nodes: dict = {}
    if engine == "max":
        # Noct-Q V4: официальный граф без Turbo LoRA, KV-кэша и Flux-shift.
        nodes["10"] = {
            "class_type": "UNETLoader",
            "inputs": {"unet_name": NOCT_MODEL, "weight_dtype": "default"},
        }
        return nodes, "10"
    if engine == "ultra":
        nodes["10"] = {
            "class_type": "UNETLoader",
            "inputs": {"unet_name": KREA_MODEL, "weight_dtype": "default"},
        }
        return nodes, "10"
    if backend == "gguf":
        nodes["10"] = {"class_type": "UnetLoaderGGUF", "inputs": {"unet_name": OMNI_MODEL_GGUF}}
    else:
        nodes["10"] = {
            "class_type": "UNETLoader",
            "inputs": {"unet_name": OMNI_MODEL_INT8, "weight_dtype": "default"},
        }
    current = "10"
    if use_turbo:
        loader = "LoraLoaderModelOnly" if lora_loader == "standard" else "LoraLoaderBypassModelOnly"
        nodes["11"] = {
            "class_type": loader,
            "inputs": {"model": [current, 0], "lora_name": TURBO_LORA, "strength_model": 1.0},
        }
        current = "11"
    nodes["12"] = {
        "class_type": "QwenImage21Cache",
        "inputs": {"model": [current, 0], "device": "auto", "dtype": "default"},
    }
    nodes["13"] = {
        "class_type": "ModelSamplingFlux",
        "inputs": {
            "model": ["12", 0],
            "max_shift": 0.693548387096774,
            "base_shift": 0.5,
            "width": width,
            "height": height,
        },
    }
    return nodes, "13"


def build_workflow(args, prompt: str, negative: str, width: int, height: int, seed: int,
                   save_prefix: str, ref_image: str | None) -> dict:
    is_max = args.engine == "max"
    is_ultra = args.engine == "ultra"
    is_editor = args.engine == "editor"
    use_turbo = (not args.no_turbo) and not is_max and not is_ultra and not is_editor
    steps = args.steps if args.steps is not None else (8 if is_editor else (16 if is_ultra else (25 if is_max else (8 if use_turbo else 35))))
    cfg = args.cfg if args.cfg is not None else (1.0 if (is_ultra or is_editor) else (3.0 if is_max else (1.0 if use_turbo else 5.0)))
    loader = args.lora_loader or ("standard" if ref_image else "bypass")
    sampler = args.sampler or ("euler_ancestral" if is_editor else ("euler" if (is_max or is_ultra) else "er_sde"))
    scheduler = args.scheduler or ("beta" if is_editor else "simple")
    if is_editor:
        # Phr00t Qwen-Image-Edit Rapid-AIO NSFW v23: единый checkpoint с CLIP и VAE.
        if ref_image is None:
            raise RuntimeError("Режим «Редактор» работает только с фотографией-референсом")
        return {
            "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": EDITOR_MODEL}},
            "7": {"class_type": "LoadImage", "inputs": {"image": ref_image}},
            "3": {
                "class_type": "TextEncodeQwenImageEditPlus",
                "inputs": {"clip": ["1", 1], "prompt": prompt, "vae": ["1", 2], "image1": ["7", 0]},
            },
            "4": {
                "class_type": "TextEncodeQwenImageEditPlus",
                "inputs": {"clip": ["1", 1], "prompt": "", "vae": ["1", 2]},
            },
            "9": {"class_type": "EmptyLatentImage", "inputs": {"width": width, "height": height, "batch_size": 1}},
            "14": {
                "class_type": "KSampler",
                "inputs": {
                    "model": ["1", 0], "positive": ["3", 0], "negative": ["4", 0], "latent_image": ["9", 0],
                    "seed": seed, "steps": steps, "cfg": cfg, "sampler_name": sampler,
                    "scheduler": scheduler, "denoise": 1.0,
                },
            },
            "15": {"class_type": "VAEDecode", "inputs": {"samples": ["14", 0], "vae": ["1", 2]}},
            "16": {"class_type": "SaveImage", "inputs": {"images": ["15", 0], "filename_prefix": save_prefix}},
        }
    nodes, model_id = model_chain(args.backend, use_turbo, loader, width, height, args.engine)
    if is_ultra:
        # Krea 2 Noct V4: официальный Krea-2 граф с CLIPLoader type=krea2 и zero-out negative.
        nodes["3"] = {
            "class_type": "CLIPLoader",
            "inputs": {"clip_name": KREA_ENCODER, "type": "krea2", "device": "default"},
        }
        nodes["4"] = {"class_type": "VAELoader", "inputs": {"vae_name": KREA_VAE}}
        nodes["5"] = {"class_type": "CLIPTextEncode", "inputs": {"clip": ["3", 0], "text": prompt}}
        nodes["6"] = {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}}
        nodes["9"] = {
            "class_type": "EmptyLatentImage",
            "inputs": {"width": width, "height": height, "batch_size": 1},
        }
        nodes["14"] = {
            "class_type": "KSampler",
            "inputs": {
                "model": [model_id, 0],
                "positive": ["5", 0],
                "negative": ["6", 0],
                "latent_image": ["9", 0],
                "seed": seed,
                "steps": steps,
                "cfg": cfg,
                "sampler_name": sampler,
                "scheduler": scheduler,
                "denoise": 1.0,
            },
        }
        nodes["15"] = {"class_type": "VAEDecode", "inputs": {"samples": ["14", 0], "vae": ["4", 0]}}
        nodes["16"] = {"class_type": "SaveImage", "inputs": {"images": ["15", 0], "filename_prefix": save_prefix}}
        return nodes
    nodes["3"] = {
        "class_type": "CLIPLoader",
        "inputs": {"clip_name": TEXT_ENCODER, "type": "qwen_image", "device": "default"},
    }
    nodes["4"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_FILE}}
    encode_inputs = {
        "clip": ["3", 0],
        "prompt": prompt,
        "negative_prompt": negative,
        "resolution": args.reference_resolution,
    }
    if ref_image is not None:
        nodes["1"] = {"class_type": "LoadImage", "inputs": {"image": ref_image}}
        nodes["2"] = {
            "class_type": "JoinImageWithAlpha",
            "inputs": {"image": ["1", 0], "alpha": ["1", 1]},
        }
        encode_inputs["images.image_1"] = ["2", 0]
        encode_inputs["vae"] = ["4", 0]
    nodes["5"] = {"class_type": "TextEncodeQwenImage21", "inputs": encode_inputs}
    nodes["9"] = {
        "class_type": "EmptyLatentImage",
        "inputs": {"width": width, "height": height, "batch_size": 1},
    }
    nodes["14"] = {
        "class_type": "KSampler",
        "inputs": {
            "model": [model_id, 0],
            "positive": ["5", 0],
            "negative": ["5", 1],
            "latent_image": ["9", 0],
            "seed": seed,
            "steps": steps,
            "cfg": cfg,
            "sampler_name": sampler,
            "scheduler": scheduler,
            "denoise": 1.0,
        },
    }
    nodes["15"] = {"class_type": "VAEDecode", "inputs": {"samples": ["14", 0], "vae": ["4", 0]}}
    nodes["16"] = {"class_type": "SaveImage", "inputs": {"images": ["15", 0], "filename_prefix": save_prefix}}
    return nodes


def submit_and_wait(workflow: dict, timeout: float) -> dict:
    payload = {"prompt": workflow, "client_id": str(uuid.uuid4())}
    queued = http_json("POST", f"{COMFY_URL}/prompt", payload, timeout=30)
    if not isinstance(queued, dict) or not queued.get("prompt_id"):
        raise RuntimeError(f"ComfyUI не принял задачу: {str(queued)[:2000]}")
    if queued.get("node_errors"):
        raise RuntimeError("Ошибки узлов ComfyUI: " + json.dumps(queued["node_errors"], ensure_ascii=False)[:3000])
    prompt_id = queued["prompt_id"]
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            hist = http_json("GET", f"{COMFY_URL}/history/{prompt_id}", timeout=15) or {}
        except Exception:
            hist = {}
        item = hist.get(prompt_id) if isinstance(hist, dict) else None
        if item:
            status = item.get("status") or {}
            state = status.get("status_str")
            if state == "error":
                details = [m for m in status.get("messages", []) if m and m[0] == "execution_error"]
                raise RuntimeError("ComfyUI вернул ошибку: " + json.dumps(details or status, ensure_ascii=False)[:3500])
            outputs = item.get("outputs") or {}
            if state == "success" or (outputs and status.get("completed", True)):
                return {"prompt_id": prompt_id, "outputs": outputs, "status": status}
        time.sleep(1.0)
    raise RuntimeError(f"Генерация не завершилась за {int(timeout)} секунд; prompt_id={prompt_id}")


def upload_comfy_image(source: Path) -> str:
    """Загрузить референс во вход ComfyUI через его HTTP API (без прямой записи в input)."""
    ext = source.suffix.lower()
    mime = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
            ".webp": "image/webp", ".bmp": "image/bmp"}.get(ext, "application/octet-stream")
    upload_name = f"local_studio_ref_{uuid.uuid4().hex[:12]}{ext}"
    boundary = "----LocalStudio" + uuid.uuid4().hex
    chunks: list[bytes] = [
        f"--{boundary}\r\n".encode(),
        f'Content-Disposition: form-data; name="image"; filename="{upload_name}"\r\n'.encode(),
        f"Content-Type: {mime}\r\n\r\n".encode(),
        source.read_bytes(),
        b"\r\n",
        f"--{boundary}\r\n".encode(),
        b'Content-Disposition: form-data; name="type"\r\n\r\ninput\r\n',
        f"--{boundary}\r\n".encode(),
        b'Content-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n',
        f"--{boundary}--\r\n".encode(),
    ]
    body = b"".join(chunks)
    req = Request(
        f"{COMFY_URL}/upload/image", data=body, method="POST",
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "Content-Length": str(len(body))},
    )
    try:
        with urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:800]
        raise RuntimeError(f"ComfyUI не принял референс (HTTP {exc.code}): {detail}") from exc
    name = data.get("name")
    if not name:
        raise RuntimeError(f"ComfyUI не вернул имя загруженного референса: {data}")
    subfolder = data.get("subfolder") or ""
    return f"{subfolder}/{name}" if subfolder else name


def cmd_image(args) -> int:
    prompt = read_prompt(args)
    if not prompt:
        raise SystemExit("Нужен непустой промпт")
    if args.width % 32 or args.height % 32:
        raise SystemExit("width и height должны быть кратны 32")
    if not (256 <= args.width <= 2048 and 256 <= args.height <= 2048):
        raise SystemExit("width и height должны быть в диапазоне 256..2048")
    out_dir = resolve_output_dir(args.output_dir)
    if args.engine == "ultra" and args.init_image:
        raise SystemExit(
            "Режим «Ультра» (Krea 2 Noct) умеет рисовать только с нуля. "
            "Для правки фотографии выбери «Редактор» (Qwen-Image-Edit)."
        )
    if args.engine == "editor" and not args.init_image:
        raise SystemExit(
            "Режим «Редактор» изменяет фотографию: добавь --init-image '<путь к фото>'. "
            "Для рисования с нуля выбери «Быстрее», «Максимум» или «Ультра»."
        )
    if args.engine == "turbo" and args.backend == "int8" and not args.no_turbo:
        raise SystemExit(
            "INT8-вариант несовместим с Turbo LoRA в этой версии ComfyUI (часть слоёв пропускается). "
            "Используй backend=gguf (по умолчанию) либо добавь --no-turbo для обычных 35 шагов."
        )
    check_image_dependencies(args.backend, args.engine)
    unload_ollama()
    ensure_comfy()

    ref_source = Path(args.init_image).expanduser().resolve() if args.init_image else None
    staged_ref = None
    save_prefix = "local_studio/" + now_local().strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:8]
    try:
        if ref_source:
            if not ref_source.is_file():
                raise RuntimeError(f"Исходная картинка не найдена: {ref_source}")
            from PIL import Image
            with Image.open(ref_source) as im:
                iw, ih = im.size
            width, height = args.width, args.height
            if args.auto_size:
                ratio = iw / ih
                clamped = min(4.0, max(0.25, ratio))
                import math
                width = max(256, 32 * round(math.sqrt(1048576 * clamped) / 32))
                height = max(256, 32 * round(math.sqrt(1048576 / clamped) / 32))
            ext = ref_source.suffix.lower()
            if ext not in (".png", ".jpg", ".jpeg", ".webp", ".bmp"):
                raise RuntimeError(f"Неподдерживаемый формат исходника: {ext}")
            staged_ref = upload_comfy_image(ref_source)
        else:
            width, height = args.width, args.height

        seed = args.seed if args.seed is not None else secrets.randbelow(2**31 - 1)
        negative = args.negative if args.negative is not None else (NOCT_NEGATIVE if args.engine == "max" else " ")
        workflow = build_workflow(args, prompt, negative, width, height, seed, save_prefix, staged_ref)
        # Сохраняем API-воркфлоу последнего запуска для воспроизводимости.
        (LOG_DIR / "last-image-workflow.json").write_text(
            json.dumps(workflow, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
        )
        started = time.monotonic()
        result = submit_and_wait(workflow, args.timeout)
        wall = round(time.monotonic() - started, 3)
        images = []
        for node_out in result["outputs"].values():
            images.extend(node_out.get("images") or [])
        if not images:
            raise RuntimeError("ComfyUI завершил задачу, но не вернул ни одной картинки")
        output_root = (COMFY_DIR / "output").resolve()
        results = []
        for n, info in enumerate(images, start=1):
            rel = Path(info.get("subfolder") or "") / info.get("filename", "")
            source = (COMFY_DIR / "output" / rel).resolve()
            if output_root not in source.parents or not source.is_file():
                raise RuntimeError(f"Некорректный или отсутствующий результат ComfyUI: {source}")
            if out_dir is None:
                results.append({"ok": True, "kind": "image", "path": str(source), "seed": seed,
                                "width": width, "height": height, "wall_sec": wall,
                                "prompt_id": result["prompt_id"]})
                continue
            slug = slugify(args.title or args.slug_from or "локальная картинка")
            suffix = source.suffix or ".png"
            stamp = now_local().strftime("%Y%m%d-%H%M%S")
            item_stem = f"{stamp}-{slug}" + (f"-{n}" if len(images) > 1 else "")
            dest = unique_output(out_dir, item_stem, suffix)
            shutil.copy2(source, dest)
            results.append({"ok": True, "kind": "image", "path": str(dest), "seed": seed,
                            "width": width, "height": height, "wall_sec": wall,
                            "prompt_id": result["prompt_id"], "steps": workflow["14"]["inputs"]["steps"],
                            "cfg": workflow["14"]["inputs"]["cfg"],
                            "model": ("qwen-edit-rapid-aio-nsfw-v23" if args.engine == "editor" else "krea2-noct-v4-int8-ultra" if args.engine == "ultra" else "noct-q-v4-int8" if args.engine == "max" else f"omni-v0.2-{args.backend}")})
        log_event("image", count=len(results), seed=seed, width=width, height=height,
                  wall_sec=wall, prompt_id=result["prompt_id"],
                  paths=[r["path"] for r in results])
        emit(results[0] if len(results) == 1 else results)
        return 0
    finally:
        if staged_ref:
            try:
                input_root = (COMFY_DIR / "input").resolve()
                candidate = (input_root / staged_ref).resolve()
                if input_root in candidate.parents:
                    candidate.unlink(missing_ok=True)
            except Exception as exc:
                log_event("cleanup_input_error", error=str(exc))


def cmd_status(_args) -> int:
    info: dict = {"ok": True}
    try:
        ollama_version = http_json("GET", f"{OLLAMA_URL}/api/version", timeout=3)
        info["ollama"] = {"running": True, "version": ollama_version.get("version")}
        try:
            info["ollama"]["models"] = http_json("GET", f"{OLLAMA_URL}/api/tags", timeout=5).get("models", [])
            info["ollama"]["loaded"] = http_json("GET", f"{OLLAMA_URL}/api/ps", timeout=5).get("models", [])
        except Exception as exc:
            info["ollama"]["detail"] = str(exc)
    except Exception:
        info["ollama"] = {"running": False}
    try:
        stats = http_json("GET", f"{COMFY_URL}/system_stats", timeout=3)
        info["comfyui"] = {
            "running": True,
            "version": (stats.get("system") or {}).get("comfyui_version"),
            "devices": [
                {"name": d.get("name"), "vram_total_mb": round((d.get("vram_total") or 0) / 1048576),
                 "vram_free_mb": round((d.get("vram_free") or 0) / 1048576)}
                for d in stats.get("devices", [])
            ],
        }
    except Exception:
        info["comfyui"] = {"running": False}
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total,memory.used,memory.free,utilization.gpu",
             "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=10, check=False,
        )
        if out.returncode == 0 and out.stdout.strip():
            parts = [p.strip() for p in out.stdout.strip().splitlines()[0].split(",")]
            info["gpu"] = {"name": parts[0], "total_mb": int(parts[1]), "used_mb": int(parts[2]),
                           "free_mb": int(parts[3]), "utilization_pct": int(parts[4])}
    except Exception as exc:
        info["gpu_error"] = str(exc)
    emit(info)
    return 0


def cmd_free(_args) -> int:
    comfy = unload_comfy()
    ollama = unload_ollama()
    emit({"ok": True, "comfy_freed": comfy, "ollama_unloaded": ollama})
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Локальная студия: Gemma 4 12B и Qwen-Image 2.1 Uncensored")
    sub = parser.add_subparsers(dest="command", required=True)

    text = sub.add_parser("text", help="сгенерировать текст локальной Gemma")
    text.add_argument("--prompt")
    text.add_argument("--prompt-file")
    text.add_argument("--output-dir", help="папка активного проекта для сохранения .md; без неё текст идёт в stdout")
    text.add_argument("--title", help="короткое название для имени файла")
    text.add_argument("--slug-from", help="альтернатива title: из какого текста сделать имя файла")
    text.add_argument("--no-save", action="store_true")
    text.add_argument("--model", default=OLLAMA_MODEL)
    text.add_argument("--num-ctx", type=int, default=16384)
    text.add_argument("--max-tokens", type=int, default=2048)
    text.add_argument("--temperature", type=float, default=0.6)
    text.add_argument("--top-p", type=float, default=0.9)
    text.add_argument("--top-k", type=int, default=64)
    text.add_argument("--repeat-penalty", type=float, default=1.1)
    text.add_argument("--keep-alive", default="10m")
    text.add_argument("--think", action="store_true", help="включить режим размышлений модели")
    text.add_argument("--timeout", type=float, default=1800)
    text.set_defaults(func=cmd_text)

    image = sub.add_parser("image", help="сгенерировать или отредактировать картинку")
    image.add_argument("--prompt")
    image.add_argument("--prompt-file")
    image.add_argument("--output-dir", help="смысловая папка активного проекта для PNG")
    image.add_argument("--title")
    image.add_argument("--slug-from", help="короткий текст для имени файла")
    image.add_argument("--width", type=int, default=1024)
    image.add_argument("--height", type=int, default=1024)
    image.add_argument("--seed", type=int)
    image.add_argument("--steps", type=int)
    image.add_argument("--cfg", type=float)
    image.add_argument("--sampler", default=None, help="по умолчанию er_sde для turbo, euler для max")
    image.add_argument("--scheduler", default=None, help="по умолчанию simple")
    image.add_argument("--negative", default=None)
    image.add_argument("--init-image", help="исходное изображение для редактирования")
    image.add_argument("--auto-size", action="store_true", help="для редактирования: размер около 1MP по пропорциям исходника")
    image.add_argument("--reference-resolution", type=int, default=1024)
    image.add_argument("--no-turbo", action="store_true")
    image.add_argument("--lora-loader", choices=["bypass", "standard"], default=None)
    image.add_argument("--backend", choices=["gguf", "int8"], default="gguf")
    image.add_argument("--engine", choices=["turbo", "max", "ultra", "editor"], default="turbo",
                       help="turbo — Omni v0.2; max — Noct-Q V4; ultra — Krea 2 Noct V4 (с нуля); editor — Qwen-Image-Edit Rapid-AIO NSFW v23 (только правка фото)")
    image.add_argument("--timeout", type=float, default=3600)
    image.set_defaults(func=cmd_image)

    status = sub.add_parser("status", help="показать сервисы, модели и VRAM")
    status.set_defaults(func=cmd_status)
    free = sub.add_parser("free", help="выгрузить обе модели из VRAM")
    free.set_defaults(func=cmd_free)
    return parser


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass
    parser = build_parser()
    args = parser.parse_args()
    try:
        return args.func(args)
    except SystemExit:
        raise
    except Exception as exc:
        log_event("error", command=args.command, error=str(exc))
        sys.stderr.write(f"ОШИБКА: {exc}\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
