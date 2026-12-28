#!/usr/bin/env python3
"""Музыка качества: ACE-Step 1.5 XL SFT BF16 + Qwen-энкодеры, полная песня → MP3."""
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


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tags", "--prompt", dest="tags", default="")
    ap.add_argument("--tags-file")
    ap.add_argument("--lyrics", default="")
    ap.add_argument("--lyrics-file")
    ap.add_argument("--duration", type=float, default=30.0)
    ap.add_argument("--bpm", type=int, default=120)
    ap.add_argument("--language", default="")
    ap.add_argument("--keyscale", default="D minor")
    ap.add_argument("--steps", type=int, default=50)
    ap.add_argument("--cfg", type=float, default=7.0)
    ap.add_argument("--sampler", default="euler_ancestral")
    ap.add_argument("--scheduler", default="simple")
    ap.add_argument("--seed", type=int)
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--title", default="music")
    ap.add_argument("--timeout", type=float, default=7200)
    args = ap.parse_args()
    tags = Path(args.tags_file).read_text(encoding="utf-8").strip() if args.tags_file else args.tags.strip()
    lyrics = Path(args.lyrics_file).read_text(encoding="utf-8").strip() if args.lyrics_file else args.lyrics.strip()
    if not tags:
        raise RuntimeError("Опиши стиль/жанр/настроение музыки")
    if not lyrics:
        lyrics = "[Instrumental]"
    language = args.language or ("ru" if any("А" <= c <= "я" or c in "Ёё" for c in lyrics + tags) else "en")
    seed = args.seed if args.seed is not None else studio.secrets.randbelow(2**31 - 1)
    duration = max(10.0, min(240.0, float(args.duration)))
    studio.unload_ollama()
    try:
        studio.unload_comfy()
    except Exception:
        pass
    time.sleep(2)
    studio.ensure_comfy()
    prefix = "local_studio/xl-" + time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:8]
    workflow = {
        "unet": {"class_type": "UNETLoader", "inputs": {"unet_name": "acestep_v1.5_xl_sft_bf16.safetensors", "weight_dtype": "default"}},
        "dual": {"class_type": "DualCLIPLoader", "inputs": {"clip_name1": "qwen_0.6b_ace15.safetensors", "clip_name2": "qwen_1.7b_ace15.safetensors", "type": "ace", "device": "default"}},
        "vae": {"class_type": "VAELoader", "inputs": {"vae_name": "ace_1.5_vae.safetensors"}},
        "enc": {"class_type": "TextEncodeAceStepAudio1.5", "inputs": {
            "clip": ["dual", 0], "tags": tags, "lyrics": lyrics, "seed": seed, "bpm": int(args.bpm),
            "duration": duration, "timesignature": "4", "language": language, "keyscale": args.keyscale,
            "generate_audio_codes": True, "cfg_scale": 2.0, "temperature": 0.85, "top_p": 0.9, "top_k": 0, "min_p": 0.0,
        }},
        "ms": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["unet", 0], "shift": 3.0, "sampling": "flow"}},
        "neg": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["enc", 0]}},
        "latent": {"class_type": "EmptyAceStep1.5LatentAudio", "inputs": {"seconds": duration, "batch_size": 1}},
        "sample": {"class_type": "KSampler", "inputs": {
            "model": ["ms", 0], "positive": ["enc", 0], "negative": ["neg", 0], "latent_image": ["latent", 0],
            "seed": seed, "steps": int(args.steps), "cfg": float(args.cfg), "sampler_name": args.sampler, "scheduler": args.scheduler, "denoise": 1.0,
        }},
        "decode": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["sample", 0], "vae": ["vae", 0]}},
        "save": {"class_type": "SaveAudioAdvanced", "inputs": {"audio": ["decode", 0], "filename_prefix": prefix, "format": "flac"}},
    }
    started = time.monotonic()
    result = studio.submit_and_wait(workflow, args.timeout)
    wall = time.monotonic() - started
    infos = []
    for out in result["outputs"].values():
        infos.extend(out.get("audio") or [])
    if not infos:
        raise RuntimeError("ComfyUI не вернул аудио XL: " + str(result["outputs"])[:1600])
    info = infos[0]
    source = (studio.COMFY_DIR / "output" / (info.get("subfolder") or "") / info["filename"]).resolve()
    if not source.is_file():
        raise RuntimeError(f"Файл аудио не найден: {source}")
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    dest = studio.unique_output(out_dir, time.strftime("%Y%m%d-%H%M%S") + "-" + studio.slugify(args.title), ".mp3")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(source), "-codec:a", "libmp3lame", "-q:a", "0", str(dest)], check=True)
    print(json.dumps({"ok": True, "kind": "music", "path": str(dest), "seed": seed, "duration": duration,
                      "steps": args.steps, "cfg": args.cfg, "bpm": args.bpm, "language": language,
                      "model": "ACE-Step 1.5 XL SFT · BF16 · 50 шагов", "wall_sec": round(wall, 2)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
