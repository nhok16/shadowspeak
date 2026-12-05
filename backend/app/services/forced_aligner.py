from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Iterable

from app.services.tts_base import WordBoundary

logger = logging.getLogger(__name__)

_whisper_model: Any = None


def whisper_segments_to_boundaries(segments: Iterable[Any]) -> list[WordBoundary]:
    """Convert faster-whisper segments (with word_timestamps=True) into WordBoundary objects."""
    boundaries: list[WordBoundary] = []
    for seg in segments:
        words = getattr(seg, "words", None) or (seg.get("words") if isinstance(seg, dict) else None) or []
        for w in words:
            text = (getattr(w, "word", None) if not isinstance(w, dict) else w.get("word")) or ""
            start_s = getattr(w, "start", None) if not isinstance(w, dict) else w.get("start")
            end_s = getattr(w, "end", None) if not isinstance(w, dict) else w.get("end")
            text = text.strip()
            if not text or start_s is None or end_s is None:
                continue
            start_ms = max(0, round(float(start_s) * 1000))
            end_ms = max(start_ms + 10, round(float(end_s) * 1000))
            boundaries.append(WordBoundary(word=text, start_ms=start_ms, end_ms=end_ms))
    return boundaries


class ForcedAligner:
    """
    Fallback word-level aligner powered by faster-whisper (word_timestamps=True)
    for TTS providers that do not emit native WordBoundary metadata.
    """

    def __init__(self, model_size: str = "base.en", device: str = "cpu") -> None:
        self.model_size = model_size
        self.device = device

    def _get_model(self) -> Any:
        global _whisper_model
        if _whisper_model is None:
            try:
                from faster_whisper import WhisperModel
            except ImportError as exc:
                raise RuntimeError(
                    "Gói 'faster-whisper' chưa được cài đặt để thực hiện forced alignment."
                ) from exc
            logger.info("Loading faster-whisper model '%s' on %s...", self.model_size, self.device)
            _whisper_model = WhisperModel(
                self.model_size,
                device=self.device,
                compute_type="int8",
            )
        return _whisper_model

    def align(self, audio_path: Path, prompt_text: str | None = None) -> list[WordBoundary]:
        model = self._get_model()
        segments, _ = model.transcribe(
            str(audio_path),
            language="en",
            word_timestamps=True,
            initial_prompt=prompt_text[:200] if prompt_text else None,
        )
        return whisper_segments_to_boundaries(segments)
