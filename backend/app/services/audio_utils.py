from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Sequence

import numpy as np

from app.config import resolve_ffmpeg

SAMPLE_RATE = 24000


def decode_to_pcm(audio_path: Path, sample_rate: int = SAMPLE_RATE) -> bytes:
    """Decode an audio file into mono 16-bit signed little-endian PCM bytes."""
    ffmpeg = resolve_ffmpeg()
    proc = subprocess.run(
        [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(audio_path),
            "-f",
            "s16le",
            "-acodec",
            "pcm_s16le",
            "-ac",
            "1",
            "-ar",
            str(sample_rate),
            "pipe:1",
        ],
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg giải mã audio thất bại: {err}")
    return proc.stdout


def decode_mp3_bytes_to_pcm(mp3_bytes: bytes, sample_rate: int = SAMPLE_RATE) -> bytes:
    """Decode in-memory MP3 bytes to mono s16le PCM via stdin pipe (zero temp disk I/O)."""
    if not mp3_bytes:
        return b""
    ffmpeg = resolve_ffmpeg()
    proc = subprocess.run(
        [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "mp3",
            "-i",
            "pipe:0",
            "-f",
            "s16le",
            "-acodec",
            "pcm_s16le",
            "-ac",
            "1",
            "-ar",
            str(sample_rate),
            "pipe:1",
        ],
        input=mp3_bytes,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg giải mã luồng MP3 thất bại: {err}")
    return proc.stdout


def encode_pcm_to_mp3(
    pcm_bytes: bytes,
    output_path: Path,
    sample_rate: int = SAMPLE_RATE,
    bitrate: str = "128k",
) -> int:
    """Encode mono s16le PCM bytes to MP3 and return exact duration in ms."""
    ffmpeg = resolve_ffmpeg()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(".tmp.mp3")
    proc = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "s16le",
            "-ar",
            str(sample_rate),
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-codec:a",
            "libmp3lame",
            "-b:a",
            bitrate,
            str(tmp_path),
        ],
        input=pcm_bytes,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"FFmpeg nén MP3 thất bại: {err}")
    tmp_path.replace(output_path)
    num_samples = len(pcm_bytes) // 2
    return round(num_samples * 1000 / sample_rate)


def make_silence_pcm(duration_ms: int, sample_rate: int = SAMPLE_RATE) -> bytes:
    num_samples = max(0, round(duration_ms * sample_rate / 1000))
    return bytes(num_samples * 2)


def probe_audio_duration_ms(audio_path: Path) -> int:
    """Measure exact audio duration in milliseconds via decoded PCM sample count."""
    pcm = decode_to_pcm(audio_path, sample_rate=SAMPLE_RATE)
    num_samples = len(pcm) // 2
    return round(num_samples * 1000 / SAMPLE_RATE)


def insert_micro_pauses_pcm(
    pcm_bytes: bytes,
    cut_times_ms: Sequence[int],
    pause_ms: int,
    sample_rate: int = SAMPLE_RATE,
) -> tuple[bytes, list[tuple[int, int]]]:
    """
    Insert clean zero-click micro-silences at specified timestamps in PCM audio.
    Returns (new_pcm_bytes, list of (original_cut_ms, inserted_pause_ms)).
    """
    if not cut_times_ms or pause_ms <= 0:
        return pcm_bytes, []

    samples = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32)
    total_samples = len(samples)
    fade_len = max(1, round(0.005 * sample_rate))  # 5ms cosine ramp
    silence = np.zeros(round(pause_ms * sample_rate / 1000), dtype=np.float32)

    sorted_cuts = sorted({c for c in cut_times_ms if 0 < c < round(total_samples * 1000 / sample_rate)})
    if not sorted_cuts:
        return pcm_bytes, []

    pieces: list[np.ndarray] = []
    applied: list[tuple[int, int]] = []
    prev_sample = 0

    for cut_ms in sorted_cuts:
        cut_sample = min(total_samples, round(cut_ms * sample_rate / 1000))
        if cut_sample <= prev_sample + fade_len:
            continue
        seg = samples[prev_sample:cut_sample].copy()
        # Smooth fade-out at cut boundary to prevent click
        fl = min(fade_len, len(seg))
        ramp_out = 0.5 * (1.0 + np.cos(np.linspace(0, np.pi, fl, dtype=np.float32)))
        seg[-fl:] *= ramp_out
        if pieces:
            ramp_in = 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fl, dtype=np.float32)))
            seg[:fl] *= ramp_in
        pieces.append(seg)
        pieces.append(silence)
        applied.append((cut_ms, pause_ms))
        prev_sample = cut_sample

    tail = samples[prev_sample:].copy()
    if pieces and len(tail) > 0:
        fl = min(fade_len, len(tail))
        ramp_in = 0.5 * (1.0 - np.cos(np.linspace(0, np.pi, fl, dtype=np.float32)))
        tail[:fl] *= ramp_in
    pieces.append(tail)

    stitched = np.concatenate(pieces)
    clipped = np.clip(np.round(stitched), -32768, 32767).astype(np.int16)
    return clipped.tobytes(), applied


def apply_stress_prosody_pcm(
    pcm_bytes: bytes,
    word_intervals: Sequence[tuple[int, int, bool]],
    sample_rate: int = SAMPLE_RATE,
) -> bytes:
    """
    Non-destructive prosodic stress enhancement on PCM audio using exact word timestamps:
    boosts content words (+2.6 dB) and attenuates function words (-2.2 dB) with smooth 15ms ramps.
    Preserves exact audio duration and timestamps (0 ms drift).
    """
    if not word_intervals or not pcm_bytes:
        return pcm_bytes

    samples = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32)
    n = len(samples)
    if n == 0:
        return pcm_bytes

    gain_curve = np.ones(n, dtype=np.float32)
    content_gain = float(10 ** (2.6 / 20))   # ~1.349x
    function_gain = float(10 ** (-2.2 / 20)) # ~0.776x
    ramp_samples = max(1, round(0.015 * sample_rate))  # 15ms smooth transition

    for start_ms, end_ms, is_content in word_intervals:
        s_idx = max(0, min(n, round(start_ms * sample_rate / 1000)))
        e_idx = max(s_idx, min(n, round(end_ms * sample_rate / 1000)))
        if e_idx <= s_idx:
            continue
        target = content_gain if is_content else function_gain
        gain_curve[s_idx:e_idx] = target

    # Smooth the step gain curve via boxcar moving average (fast O(N) via cumsum)
    kernel = min(ramp_samples, max(1, n // 4))
    if kernel > 1:
        pad_left = kernel // 2
        pad_right = kernel - 1 - pad_left
        padded = np.pad(gain_curve, (pad_left, pad_right), mode="edge")
        csum = np.cumsum(np.insert(padded, 0, 0.0))
        gain_curve = (csum[kernel:] - csum[:-kernel]) / kernel

    processed = samples * gain_curve

    # Soft peak normalization to avoid clipping on boosted content words
    peak = float(np.max(np.abs(processed)))
    max_allowed = 31500.0
    if peak > max_allowed:
        processed *= max_allowed / peak

    return np.clip(np.round(processed), -32768, 32767).astype(np.int16).tobytes()
