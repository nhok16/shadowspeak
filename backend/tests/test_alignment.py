from __future__ import annotations

from app.services.forced_aligner import whisper_segments_to_boundaries
from app.services.normalizer import normalize_text
from app.services.tts_base import (
    SSMLBuilder,
    WordBoundary,
    align_boundaries_to_spans,
    rate_float_to_percent,
)


def test_align_multiword_expansion_and_contractions() -> None:
    norm = normalize_text("I don't pay $5 today.")
    # Simulate Edge TTS returning split contraction ["don", "'t"] and expanded ["five", "dollars"]
    boundaries = [
        WordBoundary("I", 50, 180),
        WordBoundary("don", 190, 320),
        WordBoundary("'t", 320, 410),
        WordBoundary("pay", 430, 620),
        WordBoundary("five", 640, 880),
        WordBoundary("dollars", 900, 1280),
        WordBoundary("today", 1310, 1720),
    ]

    words, sentences = align_boundaries_to_spans(norm.spans, boundaries, total_duration_ms=1800)
    assert len(words) == 5
    assert [w.display for w in words] == ["I", "don't", "pay", "$5", "today."]

    # Contraction merged accurately across "don" + "'t"
    assert words[1].start_ms == 190
    assert words[1].end_ms == 410

    # "$5" spans across BOTH "five" (640ms) and "dollars" (1280ms)
    assert words[3].start_ms == 640
    assert words[3].end_ms == 1280

    # Sentence summary covers full range
    assert len(sentences) == 1
    assert sentences[0].start_ms == 50
    assert sentences[0].end_ms == 1720


def test_whisper_fallback_alignment() -> None:
    norm = normalize_text("Dr. Lee won 1st place.")
    fake_whisper_segments = [
        {
            "words": [
                {"word": " Doctor", "start": 0.05, "end": 0.42},
                {"word": " Lee", "start": 0.44, "end": 0.68},
                {"word": " won", "start": 0.70, "end": 0.92},
                {"word": " first", "start": 0.95, "end": 1.28},
                {"word": " place.", "start": 1.30, "end": 1.75},
            ]
        }
    ]
    boundaries = whisper_segments_to_boundaries(fake_whisper_segments)
    words, _ = align_boundaries_to_spans(norm.spans, boundaries, total_duration_ms=1800)

    assert len(words) == 5
    assert words[0].display == "Dr."
    assert words[0].start_ms == 50
    assert words[0].end_ms == 420
    assert words[3].display == "1st"
    assert words[3].start_ms == 950
    assert words[3].end_ms == 1280


def test_ssml_builder_and_rate_conversion() -> None:
    assert rate_float_to_percent(0.5) == "-50%"
    assert rate_float_to_percent(0.8) == "-20%"
    assert rate_float_to_percent(1.0) == "+0%"
    assert rate_float_to_percent(1.25) == "+25%"

    ssml = SSMLBuilder.build(
        voice="en-US-JennyNeural",
        rate=0.8,
        elements=[
            {"type": "phoneme", "text": "worked", "ipa": "wɜːrkt"},
            {"type": "break", "ms": 350},
            {"type": "prosody", "text": "hard", "pitch": "+5%", "volume": "+10%"},
        ],
    )
    assert '<prosody rate="-20%">' in ssml
    assert '<phoneme alphabet="ipa" ph="wɜːrkt">worked</phoneme>' in ssml
    assert '<break time="350ms"/>' in ssml
