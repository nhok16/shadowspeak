from __future__ import annotations

import pytest

from app.services.normalizer import (
    int_to_words,
    normalize_text,
    ordinal_to_words,
    reconcile_edited_normalization,
    year_to_words,
)


def test_numbers_and_ordinals() -> None:
    assert int_to_words(0) == "zero"
    assert int_to_words(42) == "forty two"
    assert int_to_words(1250) == "one thousand two hundred fifty"
    assert ordinal_to_words(1) == "first"
    assert ordinal_to_words(22) == "twenty second"
    assert ordinal_to_words(30) == "thirtieth"
    assert year_to_words(1995) == "nineteen ninety five"
    assert year_to_words(2005) == "two thousand five"
    assert year_to_words(2025) == "twenty twenty five"


def test_currency_percent_abbreviations_and_symbols() -> None:
    src = "Dr. Smith paid $5 and $12.50 in 2025 for 50% of U.S. & U.K. goods, e.g. coffee at 7:30am."
    res = normalize_text(src)

    assert "Doctor Smith paid five dollars and twelve dollars and fifty cents" in res.normalized_text
    assert "twenty twenty five" in res.normalized_text
    assert "fifty percent" in res.normalized_text
    assert "U S and U K" in res.normalized_text
    assert "for example" in res.normalized_text
    assert "seven thirty A M" in res.normalized_text
    assert res.changed_count >= 8

    # Verify original -> normalized span mapping for "$5" and "Dr."
    by_display = {s.display: s for s in res.spans}
    assert by_display["Dr."].norm_words == ["Doctor"]
    assert by_display["Dr."].sentence_index == 0  # "Dr." must NOT end sentence 0
    assert by_display["$5"].norm_words == ["five", "dollars"]
    assert by_display["$12.50"].norm_words == ["twelve", "dollars", "and", "fifty", "cents"]
    assert by_display["50%"].norm_words == ["fifty", "percent"]
    assert by_display["&"].norm_words == ["and"]


def test_sentence_and_paragraph_splitting() -> None:
    src = "Hello Dr. Brown! It costs $1.00.\n\nSecond paragraph starts on the 1st day."
    res = normalize_text(src)

    sent_indices = [s.sentence_index for s in res.spans]
    assert sent_indices[0] == 0  # Hello
    assert sent_indices[1] == 0  # Dr.
    assert sent_indices[2] == 0  # Brown!
    assert sent_indices[3] == 1  # It
    assert sent_indices[-1] == 2  # day.

    # Paragraph break flagged on "$1.00."
    dollar_span = next(s for s in res.spans if s.display == "$1.00.")
    assert dollar_span.paragraph_break_after is True
    assert dollar_span.norm_words == ["one", "dollar"]


def test_reconcile_user_edited_normalization() -> None:
    orig = "It costs $5 today."
    edited = "It costs five bucks today."
    res = reconcile_edited_normalization(orig, edited)

    assert res.normalized_text == edited
    dollar_span = next(s for s in res.spans if s.display == "$5")
    assert dollar_span.norm_words == ["five", "bucks"]
    assert dollar_span.changed is True
