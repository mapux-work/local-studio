#!/usr/bin/env python3
"""Мини-Max H3 через 10Eros-Max Turbo Hybrid Beta5 GGUF: текст → видео + синхронный звук."""
from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import studio  # noqa: E402

MODEL = "10Eros-Max-Turbo-Beta5-Q4_K_M.gguf"
ENCODER = "qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
VIDEO_VAE = "minimax_h3_video_vae_fp16.safetensors"
AUDIO_VAE = "minimax_h3_audio_vae_fp32.safetensors"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt", default="")
    ap.add_argument("--prompt-file")
    ap.add_argument("--width", type=int, default=1024)
    ap.add_argument("--height", type=int, default=576)
    ap.add_argument("--seconds", type=float, default=5.0)
    ap.add_argument("--steps", type=int, default=8)
    ap.add_argument("--sampler", default="res_multistep")
    ap.add_argument("--scheduler", default="simple")
    ap.add_argument("--seed", type=int)
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--title", default="h3-video")
    ap.add_argument("--timeout", type=float, default=172800.0)
    args = ap.parse_args()
    prompt = Path(args.prompt_file).read_text(encoding="utf-8").strip() if args.prompt_file else args.prompt.strip()
    if not prompt:
        raise RuntimeError("Пустой промпт для H3")
    width = max(256, 32 * round(args.width / 32))
    height = max(256, 32 * round(args.height / 32))
    # H3: 24 fps и допустимая сетка кадров 17k+5. Минимум для обученного диапазона — 124 кадра (~5.17 с).
    raw = max(5, round(args.seconds * 24))
    frames = raw + ((5 - raw % 17) % 17)
    if frames < 124:
        frames = 124
    seed = args.seed if args.seed is not None else studio.secrets.randbelow(2**31 - 1)
    prefix = "local_studio/h3-" + time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:8]
    studio.unload_ollama()
    try:
        studio.unload_comfy()
    except Exception:
        pass
    time.sleep(2)
    studio.ensure_comfy()
    workflow = {
        "model": {"class_type": "UnetLoaderGGUF", "inputs": {"unet_name": MODEL}},
        "clip": {"class_type": "CLIPLoaderGGUF", "inputs": {"clip_name": ENCODER, "type": "wan"}},
        "video_vae": {"class_type": "VAELoader", "inputs": {"vae_name": VIDEO_VAE}},
        "audio_vae": {"class_type": "VAELoader", "inputs": {"vae_name": AUDIO_VAE}},
        "shift": {"class_type": "MiniMaxH3SigmaShift", "inputs": {"model": ["model", 0], "shift_video": 12.0, "shift_audio": 3.0}},
        "conditioning": {"class_type": "MiniMaxH3ImageToVideo", "inputs": {
            "clip": ["clip", 0], "vae": ["video_vae", 0], "prompt": prompt,
            "width": width, "height": height, "length": frames,
        }},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": args.sampler}},
        "sigmas": {"class_type": "BasicScheduler", "inputs": {"model": ["shift", 0], "scheduler": args.scheduler, "steps": int(args.steps), "denoise": 1.0}},
        "noise": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "guider": {"class_type": "BasicGuider", "inputs": {"model": ["shift", 0], "conditioning": ["conditioning", 0]}},
        "sampling": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0],
            "sigmas": ["sigmas", 0], "latent_image": ["conditioning", 1],
        }},
        "frames": {"class_type": "VAEDecode", "inputs": {"samples": ["sampling", 0], "vae": ["video_vae", 0]}},
        "audio": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["sampling", 0], "vae": ["audio_vae", 0]}},
        "video": {"class_type": "CreateVideo", "inputs": {"images": ["frames", 0], "audio": ["audio", 0], "fps": 24.0}},
        "save": {"class_type": "SaveVideo", "inputs": {"video": ["video", 0], "filename_prefix": prefix, "format": "mp4", "codec": "auto"}},
    }
    started = time.monotonic()
    result = studio.submit_and_wait(workflow, args.timeout)
    wall = time.monotonic() - started
    infos = []
    for out in result["outputs"].values():
        for value in out.values():
            if isinstance(value, list):
                infos.extend(x for x in value if isinstance(x, dict) and x.get("filename"))
    if not infos:
        raise RuntimeError("ComfyUI не вернул видео H3: " + str(result["outputs"])[:1600])
    info = infos[0]
    source = (studio.COMFY_DIR / "output" / (info.get("subfolder") or "") / info["filename"]).resolve()
    if not source.is_file():
        raise RuntimeError(f"Видеофайл не найден: {source}")
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    dest = studio.unique_output(out_dir, time.strftime("%Y%m%d-%H%M%S") + "-" + studio.slugify(args.title), source.suffix or ".mp4")
    shutil.copy2(source, dest)
    print(json.dumps({"ok": True, "kind": "video", "path": str(dest), "seed": seed, "width": width, "height": height,
                      "frames": frames, "fps": 24, "seconds": round(frames / 24.0, 2), "steps": args.steps,
                      "sampler": args.sampler, "model": "10Eros-Max Turbo Hybrid Beta5 · MiniMax H3 · GGUF Q4_K_M", "wall_sec": round(wall, 2)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
