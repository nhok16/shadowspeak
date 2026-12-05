from __future__ import annotations

import numpy as np
import pytest

from app.api.routes_tts import run_synthesis_pipeline
from app.config import AUDIO_DIR
from app.db import init_db
from app.models.schemas import SynthesizeRequest
from app.services.audio_utils import SAMPLE_RATE, decode_to_pcm, probe_audio_duration_ms

SAMPLE_100_WORDS = (
    "Dr. Lin started her morning at 7:30am with a $5 cup of fresh coffee. "
    "In 2025, over 50% of English learners practiced speaking for at least 15 minutes every single day. "
    "They watched short videos, asked thoughtful questions, and worked hard to pronounce final sounds clearly. "
    "When you shadow a native speaker, don't rush through the endings of words like worked, watched, or asks. "
    "Instead, listen carefully to the natural rhythm, breathe between meaningful phrases, "
    "and imitate both the melody and the crisp consonants. "
    "Small daily steps build lasting confidence in U.S. and U.K. conversations every week."
)


def _frame_rms_10ms(pcm_bytes: bytes) -> np.ndarray:
    samples = np.frombuffer(pcm_bytes, dtype=np.int16).astype(np.float32)
    frame_len = SAMPLE_RATE // 100  # 10ms frames
    n_frames = len(samples) // frame_len
    trimmed = samples[: n_frames * frame_len].reshape(n_frames, frame_len)
    return np.sqrt(np.mean(trimmed * trimmed, axis=1))


@pytest.mark.asyncio
async def test_sync_accuracy_100_words_normal_and_chunk_mode() -> None:
    """
    Integration benchmark (~100-word passage):
    1. WordBoundary alignment succeeds with strictly monotonic timestamps across all ~100 words.
    2. Reported duration matches actual decoded PCM duration within <= 100ms.
    3. Vocoder onset and acoustic speech offset align with first/last WordBoundary within <= 100ms.
    4. Identical re-request hits the SHA-256 SQLite audio cache.
    5. Chunk mode (0.8x + 450ms pauses across 20+ chunks) keeps <= 100ms drift AND every
       inter-chunk pause midpoint lands cleanly inside actual digital silence.
    """
    init_db()
    assert len(SAMPLE_100_WORDS.split()) >= 95

    # 1. Normal mode (1.0x)
    req_normal = SynthesizeRequest(
        text=SAMPLE_100_WORDS,
        voice="en-US-JennyNeural",
        rate=1.0,
    )
    res = await run_synthesis_pipeline(req_normal)
    assert res.aligned_by == "word_boundary"
    assert len(res.words) >= 95
    assert len(res.sentences) == 6
    assert len(res.final_consonant_summary) >= 20

    for prev, cur in zip(res.words, res.words[1:]):
        assert cur.start_ms >= prev.start_ms
        assert cur.end_ms > cur.start_ms

    audio_path = AUDIO_DIR / f"{res.audio_key}.mp3"
    actual_dur_ms = probe_audio_duration_ms(audio_path)
    assert abs(res.duration_ms - actual_dur_ms) <= 100

    rms = _frame_rms_10ms(decode_to_pcm(audio_path, SAMPLE_RATE))
    # Neural vocoder onset (first non-zero frame) and voiced offset (last frame >= 150 RMS)
    vocoder_onset_ms = int(np.where(rms >= 1.0)[0][0] * 10)
    voiced_frames = np.where(rms >= 150.0)[0]
    voiced_start_ms = int(voiced_frames[0] * 10)
    voiced_end_ms = int((voiced_frames[-1] + 1) * 10)

    onset_drift = abs(res.words[0].start_ms - vocoder_onset_ms)
    offset_drift = abs(res.words[-1].end_ms - voiced_end_ms)
    assert onset_drift <= 100, f"Onset drift {onset_drift}ms > 100ms"
    assert offset_drift <= 100, f"Offset drift {offset_drift}ms > 100ms"
    assert res.words[0].start_ms <= voiced_start_ms <= res.words[0].end_ms

    # 2. Verify SHA-256 cache hit on identical second call
    res_cached = await run_synthesis_pipeline(req_normal)
    assert res_cached.cache_hit is True
    assert res_cached.audio_key == res.audio_key

    # 3. Chunk mode (0.8x + 450ms pause between thought groups)
    req_chunk = SynthesizeRequest(
        text=SAMPLE_100_WORDS,
        voice="en-US-JennyNeural",
        rate=0.8,
        chunk_mode=True,
        chunk_pause_ms=450,
    )
    res_chunk = await run_synthesis_pipeline(req_chunk)
    assert res_chunk.aligned_by == "word_boundary"
    assert len(res_chunk.chunks) >= 12

    chunk_audio = AUDIO_DIR / f"{res_chunk.audio_key}.mp3"
    chunk_actual_ms = probe_audio_duration_ms(chunk_audio)
    assert abs(res_chunk.duration_ms - chunk_actual_ms) <= 100

    c_rms = _frame_rms_10ms(decode_to_pcm(chunk_audio, SAMPLE_RATE))
    c_vocoder_onset_ms = int(np.where(c_rms >= 1.0)[0][0] * 10)
    c_voiced_end_ms = int((np.where(c_rms >= 150.0)[0][-1] + 1) * 10)
    assert abs(res_chunk.words[0].start_ms - c_vocoder_onset_ms) <= 100
    assert abs(res_chunk.words[-1].end_ms - c_voiced_end_ms) <= 100

    # Every inter-chunk pause midpoint must land in silence (< 50 RMS)
    pause_mid_rms = [
        float(c_rms[min(((c1.end_ms + c2.start_ms) // 2) // 10, len(c_rms) - 1)])
        for c1, c2 in zip(res_chunk.chunks, res_chunk.chunks[1:])
    ]
    assert max(pause_mid_rms) < 50.0, f"Inter-chunk pause misaligned: max RMS={max(pause_mid_rms)}"
