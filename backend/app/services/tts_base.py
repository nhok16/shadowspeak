from __future__ import annotations

import re
from abc import ABC, abstractmethod
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

from app.models.schemas import SentenceInfo, TokenSpan, VoiceInfo, WordToken


class TTSError(Exception):
    """Base error for TTS synthesis failures."""


class TTSNetworkError(TTSError):
    """Raised when the remote TTS service is unreachable or timed out."""


class TTSVoiceError(TTSError):
    """Raised when the requested voice is invalid or unavailable."""


@dataclass(frozen=True)
class WordBoundary:
    word: str
    start_ms: int
    end_ms: int


@dataclass
class RawSynthesisResult:
    audio_path: Path
    duration_ms: int
    boundaries: list[WordBoundary]
    aligned_by: str  # "word_boundary" | "forced_alignment" | "interpolated"


def rate_float_to_percent(rate: float) -> str:
    """Convert multiplier (0.5..1.5) to Edge/SSML rate percentage string ('-50%'..'+50%')."""
    pct = round((rate - 1.0) * 100)
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


class SSMLBuilder:
    """Builds W3C SSML documents for providers with supports_ssml=True (e.g. Azure Speech)."""

    @staticmethod
    def build(
        voice: str,
        rate: float,
        elements: list[dict[str, str | int]],
        locale: str = "en-US",
    ) -> str:
        """
        Build SSML from structured elements:
          - {"type": "text", "text": "..."}
          - {"type": "break", "ms": 400}
          - {"type": "phoneme", "text": "worked", "ipa": "wɜːrkt"}
          - {"type": "prosody", "text": "important", "pitch": "+6%", "volume": "+15%", "rate": "-6%"}
          - {"type": "emphasis", "text": "asked", "level": "moderate"}
        """
        parts: list[str] = []
        for el in elements:
            kind = el["type"]
            if kind == "text":
                parts.append(xml_escape(str(el["text"])))
            elif kind == "break":
                parts.append(f'<break time="{int(el["ms"])}ms"/>')
            elif kind == "phoneme":
                ipa = xml_escape(str(el["ipa"]), {'"': "&quot;"})
                txt = xml_escape(str(el["text"]))
                parts.append(f'<phoneme alphabet="ipa" ph="{ipa}">{txt}</phoneme>')
            elif kind == "emphasis":
                lvl = str(el.get("level", "moderate"))
                txt = xml_escape(str(el["text"]))
                parts.append(f'<emphasis level="{lvl}">{txt}</emphasis>')
            elif kind == "prosody":
                attrs = " ".join(
                    f'{k}="{xml_escape(str(el[k]))}"'
                    for k in ("rate", "pitch", "volume")
                    if k in el and el[k]
                )
                txt = xml_escape(str(el["text"]))
                parts.append(f"<prosody {attrs}>{txt}</prosody>")

        inner = " ".join(parts)
        rate_str = rate_float_to_percent(rate)
        return (
            f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="{locale}">'
            f'<voice name="{xml_escape(voice)}">'
            f'<prosody rate="{rate_str}">{inner}</prosody>'
            f"</voice></speak>"
        )


class TTSProvider(ABC):
    """Abstract base class so Edge TTS can be swapped for Azure, ElevenLabs, or OpenAI."""

    name: str
    supports_word_boundary: bool = False
    supports_ssml: bool = False

    @abstractmethod
    def list_voices(self) -> list[VoiceInfo]:
        ...

    def validate_voice(self, voice_id: str) -> VoiceInfo:
        for v in self.list_voices():
            if v.id == voice_id:
                return v
        raise TTSVoiceError(f"Giọng đọc '{voice_id}' không khả dụng cho nhà cung cấp '{self.name}'.")

    @abstractmethod
    async def synthesize(
        self,
        text: str,
        voice: str,
        rate: float,
        output_path: Path,
    ) -> RawSynthesisResult:
        ...

    async def synthesize_preview(self, voice: str, output_path: Path) -> Path:
        v = self.validate_voice(voice)
        sample = (
            "Hello! Welcome to ShadowSpeak. Listen carefully and repeat after me "
            "to build natural English rhythm and clear final sounds."
        )
        await self.synthesize(sample, v.id, rate=1.0, output_path=output_path)
        return output_path


_RE_ALNUM = re.compile(r"[^a-z0-9]")


def _norm_key(word: str) -> str:
    return _RE_ALNUM.sub("", word.lower())


def _merge_split_apostrophe_boundaries(boundaries: list[WordBoundary]) -> list[WordBoundary]:
    """Merge split contraction boundaries such as ['don', \"'t\"] -> [\"don't\"]."""
    merged: list[WordBoundary] = []
    for b in boundaries:
        if merged and b.word.startswith("'") and len(b.word) <= 3:
            prev = merged[-1]
            merged[-1] = WordBoundary(
                word=prev.word + b.word,
                start_ms=prev.start_ms,
                end_ms=max(prev.end_ms, b.end_ms),
            )
        else:
            merged.append(b)
    return merged


def align_boundaries_to_spans(
    spans: list[TokenSpan],
    boundaries: list[WordBoundary],
    total_duration_ms: int,
) -> tuple[list[WordToken], list[SentenceInfo]]:
    """
    Map exact TTS WordBoundary timestamps back onto original display TokenSpans.

    - Handles multi-word expansions (e.g. "$5" -> ["five", "dollars"]) by spanning
      [min(start_ms), max(end_ms)] across all normalized words of that original token.
    - Never estimates timing linearly from character count when boundaries exist.
    """
    if not spans:
        return [], []

    clean_bounds = [b for b in _merge_split_apostrophe_boundaries(boundaries) if _norm_key(b.word)]

    # Flatten normalized expected words with their owning TokenSpan index
    expected: list[tuple[str, int]] = []
    for span in spans:
        for nw in span.norm_words:
            k = _norm_key(nw)
            if k:
                expected.append((k, span.index))

    span_intervals: dict[int, list[tuple[int, int]]] = {s.index: [] for s in spans}

    if clean_bounds and expected:
        exp_keys = [k for k, _ in expected]
        bnd_keys = [_norm_key(b.word) for b in clean_bounds]
        matcher = SequenceMatcher(None, exp_keys, bnd_keys, autojunk=False)

        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                for e_idx, b_idx in zip(range(i1, i2), range(j1, j2)):
                    b = clean_bounds[b_idx]
                    span_intervals[expected[e_idx][1]].append((b.start_ms, b.end_ms))
            elif tag == "replace":
                # Map mismatched sub-sequence across the exact time window [window_start, window_end]
                b_slice = clean_bounds[j1:j2]
                if not b_slice:
                    continue
                win_start = b_slice[0].start_ms
                win_end = max(b.end_ms for b in b_slice)
                owning_spans = list(dict.fromkeys(expected[k][1] for k in range(i1, i2)))
                if len(owning_spans) == 1:
                    span_intervals[owning_spans[0]].append((win_start, win_end))
                else:
                    n = len(owning_spans)
                    step = max(1, (win_end - win_start) / n)
                    for offset_i, sp_idx in enumerate(owning_spans):
                        s_ms = round(win_start + offset_i * step)
                        e_ms = round(win_start + (offset_i + 1) * step) if offset_i < n - 1 else win_end
                        span_intervals[sp_idx].append((s_ms, max(s_ms, e_ms)))

    # Resolve final [start_ms, end_ms] for each span, anchoring unmatched spans between neighbors
    resolved: list[tuple[int, int] | None] = []
    for span in spans:
        intervals = span_intervals[span.index]
        if intervals:
            s_ms = min(iv[0] for iv in intervals)
            e_ms = max(iv[1] for iv in intervals)
            resolved.append((s_ms, max(s_ms + 20, e_ms)))
        else:
            resolved.append(None)

    # Fill any unmatched spans strictly between surrounding real boundary anchors
    n_spans = len(resolved)
    i = 0
    while i < n_spans:
        if resolved[i] is not None:
            i += 1
            continue
        run_start = i
        while i < n_spans and resolved[i] is None:
            i += 1
        run_end = i  # exclusive
        prev_ms = resolved[run_start - 1][1] if run_start > 0 and resolved[run_start - 1] else 0
        next_ms = (
            resolved[run_end][0]
            if run_end < n_spans and resolved[run_end]
            else max(total_duration_ms, prev_ms + 100 * (run_end - run_start))
        )
        next_ms = max(next_ms, prev_ms)
        count = run_end - run_start
        slice_ms = (next_ms - prev_ms) / count
        for k in range(count):
            s_ms = round(prev_ms + k * slice_ms)
            e_ms = round(prev_ms + (k + 1) * slice_ms)
            resolved[run_start + k] = (s_ms, max(s_ms, e_ms))

    # Enforce monotonic start timestamps while preserving true WordBoundary values
    words: list[WordToken] = []
    prev_start = 0
    for span, timing in zip(spans, resolved):
        assert timing is not None
        s_ms, e_ms = timing
        if s_ms < prev_start:
            s_ms = prev_start
        if e_ms < s_ms:
            e_ms = s_ms + 30
        prev_start = s_ms
        words.append(
            WordToken(
                index=span.index,
                display=span.display,
                normalized=span.normalized,
                start_ms=s_ms,
                end_ms=e_ms,
                sentence_index=span.sentence_index,
                chunk_index=span.sentence_index,
                paragraph_break_after=span.paragraph_break_after,
            )
        )

    # Aggregate SentenceInfo
    sentence_groups: dict[int, list[WordToken]] = {}
    for w in words:
        sentence_groups.setdefault(w.sentence_index, []).append(w)

    sentences: list[SentenceInfo] = []
    for s_idx in sorted(sentence_groups):
        group = sentence_groups[s_idx]
        sentences.append(
            SentenceInfo(
                index=s_idx,
                text=" ".join(w.display for w in group),
                start_word_idx=group[0].index,
                end_word_idx=group[-1].index,
                start_ms=group[0].start_ms,
                end_ms=group[-1].end_ms,
            )
        )

    return words, sentences
