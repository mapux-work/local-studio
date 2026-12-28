#!/usr/bin/env python3
"""MiniMax H3 · 10Eros-Max Turbo Hybrid Beta5 GGUF: текст → видео + синхронный звук.

Один проход H3: 5, 10 или 15 секунд (сетка 17k+5 кадров, максимум 362).
Длинный ролик (30 с): три связанных плана по ~10,125 с. Каждый следующий начинается
с последнего кадра предыдущего; итог собирается ffmpeg xfade + acrossfade.
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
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
FPS = 24
MIN_FRAMES = 124       # 5,1667 с
MAX_SINGLE_FRAMES = 362  # 15,0833 с — родной предел одного прохода H3
LONG_THRESHOLD = 29.5


def frames_for(seconds: float) -> int:
    """Округлить длительность вверх до допустимой сетки H3 17k+5."""
    raw = max(5, round(seconds * FPS))
    frames = raw + ((5 - raw % 17) % 17)
    return max(MIN_FRAMES, frames)


def find_output(result: dict) -> Path:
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
    return source


def run_h3(prompt: str, width: int, height: int, frames_text: int, steps: int, sampler: str,
           scheduler: str, seed: int, timeout: float, first_frame: str | None = None) -> tuple[Path, float]:
    prefix = "local_studio/h3-" + time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:8]
    workflow = {
        "model": {"class_type": "UnetLoaderGGUF", "inputs": {"unet_name": MODEL}},
        "clip": {"class_type": "CLIPLoaderGGUF", "inputs": {"clip_name": ENCODER, "type": "wan"}},
        "video_vae": {"class_type": "VAELoader", "inputs": {"vae_name": VIDEO_VAE}},
        "audio_vae": {"class_type": "VAELoader", "inputs": {"vae_name": AUDIO_VAE}},
        "shift": {"class_type": "MiniMaxH3SigmaShift", "inputs": {"model": ["model", 0], "shift_video": 12.0, "shift_audio": 3.0}},
        "conditioning": {"class_type": "MiniMaxH3ImageToVideo", "inputs": {
            "clip": ["clip", 0], "vae": ["video_vae", 0], "prompt": prompt,
            "width": width, "height": height, "length": frames_text,
        }},
        "sampler": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": sampler}},
        "sigmas": {"class_type": "BasicScheduler", "inputs": {"model": ["shift", 0], "scheduler": scheduler, "steps": int(steps), "denoise": 1.0}},
        "noise": {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}},
        "guider": {"class_type": "BasicGuider", "inputs": {"model": ["shift", 0], "conditioning": ["conditioning", 0]}},
        "sampling": {"class_type": "SamplerCustomAdvanced", "inputs": {
            "noise": ["noise", 0], "guider": ["guider", 0], "sampler": ["sampler", 0],
            "sigmas": ["sigmas", 0], "latent_image": ["conditioning", 1],
        }},
        "frames": {"class_type": "VAEDecode", "inputs": {"samples": ["sampling", 0], "vae": ["video_vae", 0]}},
        "audio": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["sampling", 0], "vae": ["audio_vae", 0]}},
        "video": {"class_type": "CreateVideo", "inputs": {"images": ["frames", 0], "audio": ["audio", 0], "fps": float(FPS)}},
        "save": {"class_type": "SaveVideo", "inputs": {"video": ["video", 0], "filename_prefix": prefix, "format": "mp4", "codec": "auto"}},
    }
    if first_frame:
        workflow["first_frame_image"] = {"class_type": "LoadImage", "inputs": {"image": first_frame}}
        workflow["conditioning"]["inputs"]["first_frame"] = ["first_frame_image", 0]
    started = time.monotonic()
    result = studio.submit_and_wait(workflow, timeout)
    return find_output(result), time.monotonic() - started


def extract_last_frame(video: Path, target: Path) -> None:
    proc = subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-sseof", "-0.09", "-i", str(video), "-an", "-frames:v", "1", "-update", "1", str(target)],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    if proc.returncode != 0 or not target.is_file() or target.stat().st_size == 0:
        raise RuntimeError("Не удалось извлечь последний кадр для продолжения: " + proc.stderr[-800:])
    from PIL import Image
    with Image.open(target) as img:
        img.verify()


def stitch_clips(parts: list[Path], dest: Path, fade: float) -> str:
    """Плавно соединить части: xfade видео + acrossfade звука. Возвращает имя способа."""
    cmd = ["ffmpeg", "-y", "-loglevel", "error"]
    for part in parts:
        cmd += ["-i", str(part)]
    filters = []
    for i in range(len(parts)):
        filters.append(f"[{i}:v]fps=24,settb=AVTB,format=yuv420p,setpts=PTS-STARTPTS[v{i}]")
        filters.append(f"[{i}:a:0]aresample=async=1:first_pts=0,aformat=sample_rates=32000:channel_layouts=stereo,asetpts=PTS-STARTPTS[a{i}]")
    duration = float(probe(parts[0])[0])
    vprev, aprev = "[v0]", "[a0]"
    offset = duration - fade
    for i in range(1, len(parts)):
        vout, aout = f"[vx{i}]", f"[ax{i}]"
        filters.append(f"{vprev}[v{i}]xfade=transition=fade:duration={fade:.3f}:offset={offset:.6f}{vout}")
        filters.append(f"{aprev}[a{i}]acrossfade=d={fade:.3f}:c1=tri:c2=tri{aout}")
        vprev, aprev = vout, aout
        offset += duration - fade
    base = cmd + ["-filter_complex", ";".join(filters), "-map", vprev, "-map", aprev, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "24", "-c:a", "aac", "-b:a", "192k", "-ar", "32000", "-ac", "2", "-movflags", "+faststart", "-t", f"{offset + fade:.6f}", str(dest)]
    proc = subprocess.run(base, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode == 0 and dest.is_file() and dest.stat().st_size > 10000:
        return "xfade+acrossfade"
    # Аварийный запас: ровная стыковка без перехода, чтобы не потерять уже сгенерированные планы.
    filters = []
    for i in range(len(parts)):
        filters.append(f"[{i}:v]fps=24,format=yuv420p,setpts=PTS-STARTPTS[v{i}]")
        filters.append(f"[{i}:a:0]aresample=async=1:first_pts=0,aformat=sample_rates=32000:channel_layouts=stereo,asetpts=PTS-STARTPTS[a{i}]")
    filters.append("".join(f"[v{i}][a{i}]" for i in range(len(parts))) + f"concat=n={len(parts)}:v=1:a=1[v][a]")
    fallback = cmd + ["-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "24", "-c:a", "aac", "-b:a", "192k", "-ar", "32000", "-ac", "2", "-movflags", "+faststart", str(dest)]
    fallback_proc = subprocess.run(fallback, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if fallback_proc.returncode != 0 or not dest.is_file():
        raise RuntimeError("ffmpeg не склеил части H3: " + (proc.stderr or fallback_proc.stderr)[-1800:])
    return "concat"


def probe(path: Path):
    data = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels,nb_frames", "-of", "json", str(path)], capture_output=True, text=True, check=True).stdout)
    return float(data["format"]["duration"]), data["streams"]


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
    ap.add_argument("--transition", type=float, default=0.2)
    ap.add_argument("--resume-dir", default="", help="Папка _tmp/h3-parts-* с уже готовыми part-NN.mp4; для возобновления задай тот же --seed")
    args = ap.parse_args()
    prompt = Path(args.prompt_file).read_text(encoding="utf-8").strip() if args.prompt_file else args.prompt.strip()
    if not prompt:
        raise RuntimeError("Пустой промпт для H3")
    width = max(256, 32 * round(args.width / 32))
    height = max(256, 32 * round(args.height / 32))
    long_mode = args.seconds >= LONG_THRESHOLD
    if long_mode:
        seg_frames = frames_for(10.0)
        seg_count = max(2, math.ceil(args.seconds / (seg_frames / FPS) - 0.025))
        frames_text = None
    else:
        frames_text = frames_for(args.seconds)
        if frames_text > MAX_SINGLE_FRAMES:
            raise RuntimeError("Один проход H3 поддерживает максимум 15 секунд (362 кадра); для длинного ролика укажи не менее 30 секунд.")
        seg_frames, seg_count = frames_text, 1
    base_seed = args.seed if args.seed is not None else studio.secrets.randbelow(2**31 - 1)
    job = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    if args.resume_dir:
        if args.seed is None:
            raise RuntimeError("Для --resume-dir укажи --seed исходного запуска, чтобы сохранить воспроизводимость")
        parts_dir = Path(args.resume_dir).resolve()
        if not parts_dir.is_dir():
            raise RuntimeError(f"Нет папки для возобновления: {parts_dir}")
        job = parts_dir.name.removeprefix("h3-parts-")
    else:
        parts_dir = ROOT / "_tmp" / ("h3-parts-" + job)
        parts_dir.mkdir(parents=True, exist_ok=True)
    temp_inputs: list[Path] = []
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    studio.unload_ollama()
    if not args.resume_dir:
        try:
            studio.unload_comfy()
        except Exception:
            pass
        time.sleep(2)
    studio.ensure_comfy()
    started = time.monotonic()
    segments = []
    parts: list[Path] = []
    try:
        for index in range(seg_count):
            seed = base_seed + index
            part = parts_dir / f"part-{index + 1:02d}.mp4"
            if args.resume_dir and part.is_file():
                old_duration, old_streams = probe(part)
                old_video = next((s for s in old_streams if s.get("codec_type") == "video"), {})
                if int(old_video.get("nb_frames") or 0) == seg_frames and abs(old_duration - seg_frames / FPS) < 0.08:
                    parts.append(part)
                    segments.append({"index": index + 1, "seed": seed, "frames": seg_frames, "planned_sec": round(seg_frames / FPS, 3), "wall_sec": None, "continuation_from_previous": index > 0, "resumed_cached": True})
                    continue
                raise RuntimeError(f"Нельзя возобновить: {part} не соответствует {seg_frames} кадрам H3")
            if index == 0:
                seg_prompt = prompt
            else:
                seg_prompt = prompt + f"\n\n[DIRECT CONTINUATION — PART {index + 1} OF {seg_count}] This is one continuous cinematic sequence, not a new scene. The supplied first frame is the exact last frame of the previous part: begin seamlessly from it. Keep the same identities, faces, hair, clothing, body shapes, objects, environment, lighting, camera style and color grading. Continue naturally the next {seg_frames / FPS:.2f} seconds of the action, with lifelike motion and expressions. Do not restart the story, do not repeat earlier events, no fade from black, no title cards, no credits. overall_soundscape: continue the same ambient sound bed, room tone, voices and acoustic atmosphere with consistent loudness and timbre; do not announce a new clip."
            first_name = None
            first_path = None
            if index > 0:
                first_path = parts_dir / f"first-frame-for-{index + 1:02d}.png"
                extract_last_frame(parts[index - 1], first_path)
                first_name = studio.upload_comfy_image(first_path)
                temp_inputs.append((studio.COMFY_DIR / "input" / first_name).resolve())
            source, seg_wall = run_h3(seg_prompt, width, height, seg_frames, args.steps, args.sampler, args.scheduler, seed, args.timeout, first_frame=first_name)
            shutil.copy2(source, part)
            parts.append(part)
            segments.append({"index": index + 1, "seed": seed, "frames": seg_frames, "planned_sec": round(seg_frames / FPS, 3), "wall_sec": round(seg_wall, 2), "continuation_from_previous": index > 0})
        joined = "single"
        if len(parts) == 1:
            ext = parts[0].suffix or ".mp4"
            dest = studio.unique_output(out_dir, time.strftime("%Y%m%d-%H%M%S") + "-" + studio.slugify(args.title), ext)
            shutil.copy2(parts[0], dest)
        else:
            dest = studio.unique_output(out_dir, time.strftime("%Y%m%d-%H%M%S") + "-" + studio.slugify(args.title), ".mp4")
            joined = stitch_clips(parts, dest, max(0.05, min(0.5, args.transition)))
        actual_sec, streams = probe(dest)
        vstream = next((s for s in streams if s.get("codec_type") == "video"), {})
        astream = next((s for s in streams if s.get("codec_type") == "audio"), {})
        total_frames = int(vstream.get("nb_frames") or round(actual_sec * FPS))
        wall = time.monotonic() - started
        result = {"ok": True, "kind": "video", "path": str(dest), "seed": base_seed, "width": width, "height": height,
                  "frames": total_frames, "fps": FPS, "seconds": round(actual_sec, 3), "requested_seconds": args.seconds,
                  "steps": args.steps, "sampler": args.sampler, "mode": "long" if len(parts) > 1 else "single",
                  "segments": segments, "join": joined, "transition_sec": args.transition if len(parts) > 1 else 0,
                  "video_codec": vstream.get("codec_name"), "audio_codec": astream.get("codec_name"),
                  "audio_sample_rate": int(astream.get("sample_rate") or 0), "audio_channels": astream.get("channels"),
                  "model": "10Eros-Max Turbo Hybrid Beta5 · MiniMax H3 · GGUF Q4_K_M", "wall_sec": round(wall, 2)}
        shutil.rmtree(parts_dir, ignore_errors=True)
    except Exception:
        # Сохраняем уже готовые части в _tmp для диагностики/возобновления, не выдаём их за финальный ролик.
        print(f"H3: промежуточные части сохранены в {parts_dir}", file=sys.stderr, flush=True)
        raise
    finally:
        for path in temp_inputs:
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass
    raise SystemExit(main())
