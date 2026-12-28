#!/usr/bin/env python3
"""Локальное видео: Wan 2.2 Rapid Mega AIO NSFW v12.1 GGUF (текст → MP4)."""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import studio  # noqa: E402

MODEL = "wan2.2-rapid-mega-aio-nsfw-v12.1-Q5_K.gguf"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt", default="")
    ap.add_argument("--prompt-file")
    ap.add_argument("--negative", default="blurry, low quality, static image, deformed, disfigured, watermark, text, cartoon, low resolution")
    ap.add_argument("--width", type=int, default=832)
    ap.add_argument("--height", type=int, default=480)
    ap.add_argument("--seconds", type=float, default=3.0)
    ap.add_argument("--fps", type=int, default=16)
    ap.add_argument("--steps", type=int, default=4)
    ap.add_argument("--seed", type=int)
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--title", default="video")
    ap.add_argument("--timeout", type=float, default=7200)
    args = ap.parse_args()
    prompt = Path(args.prompt_file).read_text(encoding="utf-8").strip() if args.prompt_file else args.prompt.strip()
    if not prompt:
        raise RuntimeError("Пустой промпт для видео")
    # Wan: длина 4n+1 кадров. Округляем вверх до ближайшего допустимого значения.
    frames = max(17, int(4 * round((args.seconds * args.fps - 1) / 4) + 1))
    width = max(256, 16 * round(args.width / 16))
    height = max(256, 16 * round(args.height / 16))
    seed = args.seed if args.seed is not None else studio.secrets.randbelow(2**31 - 1)
    prefix = "local_studio/" + time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:8]
    studio.unload_ollama()
    try:
        studio.unload_comfy()
    except Exception:
        pass
    time.sleep(2)
    studio.ensure_comfy()
    workflow = {
        "1": {"class_type": "UnetLoaderGGUF", "inputs": {"unet_name": MODEL}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "default"}},
        "3": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": args.negative}},
        "5": {"class_type": "VAELoader", "inputs": {"vae_name": "wan_2.1_vae.safetensors"}},
        "6": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": 8.0}},
        "7": {"class_type": "WanVaceToVideo", "inputs": {
            "positive": ["3", 0], "negative": ["4", 0], "vae": ["5", 0],
            "width": width, "height": height, "length": frames, "batch_size": 1, "strength": 0.0,
        }},
        "8": {"class_type": "KSampler", "inputs": {
            "model": ["6", 0], "positive": ["7", 0], "negative": ["7", 1], "latent_image": ["7", 2],
            "seed": seed, "steps": int(args.steps), "cfg": 1.0, "sampler_name": "euler", "scheduler": "beta", "denoise": 1.0,
        }},
        "9": {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["5", 0]}},
        "10": {"class_type": "SaveWEBM", "inputs": {"images": ["9", 0], "filename_prefix": prefix, "codec": "vp9", "fps": float(args.fps), "crf": 20.0}},
    }
    started = time.monotonic()
    result = studio.submit_and_wait(workflow, args.timeout)
    wall = time.monotonic() - started
    infos = []
    for out in result["outputs"].values():
        infos.extend(out.get("images") or [])
    if not infos:
        raise RuntimeError("ComfyUI не вернул видео: " + str(result["outputs"])[:1200])
    info = infos[0]
    source = (studio.COMFY_DIR / "output" / (info.get("subfolder") or "") / info["filename"]).resolve()
    if not source.is_file():
        raise RuntimeError(f"Видеофайл не найден: {source}")
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    dest = studio.unique_output(out_dir, time.strftime("%Y%m%d-%H%M%S") + "-" + studio.slugify(args.title), ".mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(source), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", "-an", str(dest)], check=True)
    print(json.dumps({"ok": True, "kind": "video", "path": str(dest), "seed": seed, "width": width, "height": height,
                      "frames": frames, "fps": args.fps, "seconds": round(frames / args.fps, 2), "steps": args.steps,
                      "model": "Wan 2.2 Rapid Mega AIO NSFW v12.1 · Q5_K", "wall_sec": round(wall, 2)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
