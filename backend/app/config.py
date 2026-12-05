from __future__ import annotations

import os
import shutil
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("SHADOWSPEAK_DATA_DIR", BASE_DIR / "data"))
AUDIO_DIR = DATA_DIR / "audio"
PREVIEW_DIR = DATA_DIR / "previews"
WORD_AUDIO_DIR = DATA_DIR / "words"
EXPORT_DIR = DATA_DIR / "exports"
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "shadowspeak.db"

MAX_TEXT_LENGTH = 5000
MIN_RATE = 0.5
MAX_RATE = 1.5

for _d in (DATA_DIR, AUDIO_DIR, PREVIEW_DIR, WORD_AUDIO_DIR, EXPORT_DIR, UPLOAD_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def resolve_ffmpeg() -> str:
    """Return system ffmpeg if available, otherwise bundled imageio-ffmpeg binary."""
    env_bin = os.getenv("FFMPEG_PATH")
    if env_bin and Path(env_bin).exists():
        return env_bin
    sys_bin = shutil.which("ffmpeg")
    if sys_bin:
        return sys_bin
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:
        raise RuntimeError(
            "Không tìm thấy FFmpeg trên hệ thống. Vui lòng cài FFmpeg hoặc gói imageio-ffmpeg."
        ) from exc
