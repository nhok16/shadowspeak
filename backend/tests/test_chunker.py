from __future__ import annotations

from app.models.schemas import WordToken
from app.services.chunker import (
    assign_chunks_to_words,
    compute_thought_group_breaks,
    normalize_custom_chunk_breaks,
)
from app.services.normalizer import normalize_text


def test_thought_group_chunking_respects_punctuation_and_length() -> None:
    text = (
        "When you shadow a native speaker, don't rush through the endings of words, "
        "because clear rhythm and crisp consonants build lasting confidence in daily conversations."
    )
    norm = normalize_text(text)
    starts = compute_thought_group_breaks(norm.spans)

    assert starts[0] == 0
    assert len(starts) >= 4

    # Check chunk lengths are mostly in 2..7 range and never 1-word orphans
    lengths = [
        (starts[i + 1] - starts[i]) if i + 1 < len(starts) else (len(norm.spans) - starts[i])
        for i in range(len(starts))
    ]
    assert all(2 <= ln <= 7 for ln in lengths), f"Unexpected chunk sizes: {lengths}"

    # Comma after "speaker," should trigger a chunk break on "don't"
    dont_idx = next(s.index for s in norm.spans if s.display == "don't")
    assert dont_idx in starts


def test_custom_chunk_breaks_preserve_sentence_starts() -> None:
    norm = normalize_text("First sentence has five words. Second sentence also has five.")
    # User passes only index 3; sentence 2 start (index 5) must be preserved automatically
    breaks = normalize_custom_chunk_breaks(norm.spans, [3])
    assert 0 in breaks
    assert 3 in breaks
    assert 5 in breaks

    words = [
        WordToken(
            index=sp.index,
            display=sp.display,
            normalized=sp.normalized,
            start_ms=sp.index * 300,
            end_ms=(sp.index + 1) * 300,
            sentence_index=sp.sentence_index,
        )
        for sp in norm.spans
    ]
    chunks = assign_chunks_to_words(words, breaks)
    assert len(chunks) == 3
    assert chunks[0].text == "First sentence has"
    assert chunks[1].text == "five words."
    assert chunks[2].text == "Second sentence also has five."
    assert words[3].chunk_index == 1
    assert words[5].chunk_index == 2
