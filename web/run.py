#!/usr/bin/env python3
"""Запуск «Локальной студии»: поднять локальный сервер (если он ещё не работает) и открыть Chrome."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.request import urlopen


WEB_DIR = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 8788
URL = f"http://{HOST}:{PORT}"
LOG_DIR = WEB_DIR.parent / "logs"
LOG_DIR.mkdir(exist_ok=True)
CREATE_NO_WINDOW = 0x08000000
DETACHED_PROCESS = 0x00000008


def alive() -> bool:
    try:
        # /api/health опрашивает Ollama и ComfyUI; при холодном старте или спящем
        # ComfyUI ответ может занять несколько секунд. Короткий таймаут давал
        # ложное «сервер не поднялся», хотя uvicorn уже слушал порт.
        with urlopen(f"{URL}/api/health", timeout=8.0) as response:
            return response.status == 200
    except Exception:
        return False


def log(message: str) -> None:
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")
    with (LOG_DIR / "launcher.log").open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(f"{stamp} {message}\n")


def start_server() -> bool:
    if alive():
        return True
    # pythonw.exe не имеет консоли; uvicorn запускаем отдельным независимым процессом.
    python = WEB_DIR / ".venv" / "Scripts" / "python.exe"
    pythonw = WEB_DIR / ".venv" / "Scripts" / "pythonw.exe"
    executable = pythonw if pythonw.exists() else python
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONUNBUFFERED"] = "1"
    logfile = (LOG_DIR / "web-server.log").open("ab", buffering=0)
    subprocess.Popen(
        [str(executable), "-m", "uvicorn", "app:app", "--host", HOST, "--port", str(PORT), "--log-level", "warning"],
        cwd=str(WEB_DIR),
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=logfile,
        stderr=subprocess.STDOUT,
        creationflags=CREATE_NO_WINDOW | DETACHED_PROCESS,
        close_fds=True,
    )
    log("server launch requested")
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if alive():
            log("server is healthy")
            return True
        time.sleep(0.4)
    log("server did not become healthy in 30s")
    return False


def find_chrome() -> str | None:
    candidates = [
        shutil.which("chrome"),
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return candidate
    return None


def open_browser() -> None:
    chrome = find_chrome()
    if chrome:
        # Отдельный профиль Chrome: окно студии не смешивается с личными вкладками
        # и гарантированно открывается, даже если Chrome уже запущен.
        profile_dir = WEB_DIR / "data" / "chrome-profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        process = subprocess.Popen(
            [chrome, f"--app={URL}", f"--user-data-dir={profile_dir}", "--no-first-run",
             "--no-default-browser-check", "--window-size=1440,960", "--window-position=80,60"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
        )
        try:
            exit_code = process.wait(timeout=2.0)
            log(f"Chrome app process exited immediately (code {exit_code}); using shell open fallback")
        except subprocess.TimeoutExpired:
            log("opened in Chrome app window")
            return
    else:
        log("Chrome executable not found; using shell open fallback")
    # Запасной путь: ShellExecute откроет URL в браузере по умолчанию (у пользователя это Chrome).
    # Нужен только в необычных окружениях, где Chrome не может стартовать дочерним процессом.
    if hasattr(os, "startfile"):
        os.startfile(URL)
    else:
        import webbrowser
        webbrowser.open(URL)
    log("shell open fallback requested")


def main() -> int:
    no_browser = "--no-browser" in sys.argv
    if not start_server():
        # Если сервер не поднялся, покажем пользователю лог через стандартный проводник.
        logfile = LOG_DIR / "web-server.log"
        try:
            subprocess.Popen(["notepad.exe", str(logfile)], close_fds=True)
        except Exception:
            pass
        return 1
    if not no_browser:
        open_browser()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
