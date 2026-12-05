from __future__ import annotations

from typing import Literal, Sequence

from app.models.schemas import ChunkInfo, SentenceInfo


def _format_ts(ms: int, sep: str) -> str:
    ms = max(0, int(ms))
    hours, rem = divmod(ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, millis = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}{sep}{millis:03d}"


def generate_subtitles(
    sentences: Sequence[SentenceInfo],
    chunks: Sequence[ChunkInfo],
    fmt: Literal["srt", "vtt"] = "srt",
    mode: Literal["sentence", "chunk"] = "sentence",
) -> str:
    """Export synchronized .srt or .vtt subtitles grouped by sentence or by thought-group chunk."""
    items = chunks if (mode == "chunk" and chunks) else sentences
    sep = "," if fmt == "srt" else "."
    lines: list[str] = []

    if fmt == "vtt":
        lines.append("WEBVTT")
        lines.append("")

    for idx, item in enumerate(items, start=1):
        start_s = _format_ts(item.start_ms, sep)
        end_s = _format_ts(max(item.end_ms, item.start_ms + 150), sep)
        if fmt == "srt":
            lines.append(str(idx))
        lines.append(f"{start_s} --> {end_s}")
        lines.append(item.text.strip())
        lines.append("")

    return "\n".join(lines).strip() + "\n"
