#!/usr/bin/env python3
"""Локальная речь: Qwen3-TTS VoiceDesign (текст + описание голоса → WAV)."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch

ROOT = Path(__file__).resolve().parents[1]
MODEL_ID = os.environ.get("LOCAL_STUDIO_TTS_MODEL", "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign")


def slug(text: str) -> str:
    text = re.sub(r"[^\w\s-]", "", text.lower(), flags=re.UNICODE)
    return re.sub(r"[\s_-]+", "-", text).strip("-")[:48] or "voice"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prompt")
    ap.add_argument("--prompt-file")
    ap.add_argument("--voice", default="A warm, expressive adult voice with clear pronunciation and natural pacing.")
    ap.add_argument("--language", default="Auto")
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--title", default="voice")
    args = ap.parse_args()
    text = Path(args.prompt_file).read_text(encoding="utf-8").strip() if args.prompt_file else (args.prompt or "").strip()
    if not text:
        raise RuntimeError("Пустой текст для озвучивания")
    from qwen_tts import Qwen3TTSModel
    out = Path(args.output_dir)
    out.mkdir(parents=True, exist_ok=True)
    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device.startswith("cuda") else torch.float32
    started = time.monotonic()
    model = Qwen3TTSModel.from_pretrained(MODEL_ID, device_map=device, dtype=dtype)
    load_sec = time.monotonic() - started
    language = args.language
    if language.lower() == "auto":
        language = "Russian" if re.search(r"[А-Яа-яЁё]", text) else "English"
    t0 = time.monotonic()
    wavs, sr = model.generate_voice_design(text=text, language=language, instruct=args.voice)
    gen_sec = time.monotonic() - t0
    dest = out / (time.strftime("%Y%m%d-%H%M%S") + "-" + slug(args.title) + ".wav")
    audio = np.asarray(wavs[0], dtype=np.float32)
    sf.write(str(dest), audio, int(sr))
    print(json.dumps({"ok": True, "kind": "voice", "path": str(dest), "model": MODEL_ID, "language": language,
                      "duration_sec": round(len(audio) / float(sr), 2), "sample_rate": int(sr),
                      "load_sec": round(load_sec, 2), "gen_sec": round(gen_sec, 2)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
