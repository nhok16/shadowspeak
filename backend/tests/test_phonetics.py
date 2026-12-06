from __future__ import annotations

import pytest

from app.models.schemas import WordToken
from app.services.nlp_analyzer import tag_sentence_stress
from app.services.phonetics import (
    analyze_word_phonetics,
    arpabet_to_ipa,
    enrich_words_with_phonetics,
    extract_final_consonant,
    lookup_arpabet,
)


def test_arpabet_to_ipa_with_stress_marks() -> None:
    # Multi-syllable word gets primary stress mark ˈ placed before stressed syllable
    ipa_imp, p_idx, total = arpabet_to_ipa(lookup_arpabet("important"))
    assert "ˈ" in ipa_imp
    assert total == 3
    assert p_idx == 1

    ipa_morning, p_idx2, total2 = arpabet_to_ipa(lookup_arpabet("morning"))
    assert ipa_morning.startswith("ˈ")
    assert total2 == 2
    assert p_idx2 == 0
    assert "ŋ" in ipa_morning


def test_ed_suffix_pronunciation_and_highlight_letters() -> None:
    # worked -> /t/, highlights "ed", cluster /kt/
    ipa, _, fc = analyze_word_phonetics("worked")
    assert fc is not None
    assert fc.suffix_type == "ed"
    assert fc.suffix_ipa == "/t/"
    assert fc.category == "plosive"
    assert fc.is_cluster is True
    assert "worked"[fc.letters_start : fc.letters_end] == "ed"

    # played -> /d/, highlights "ed"
    _, _, fc_played = analyze_word_phonetics("played")
    assert fc_played is not None
    assert fc_played.suffix_type == "ed"
    assert fc_played.suffix_ipa == "/d/"
    assert "played"[fc_played.letters_start : fc_played.letters_end] == "ed"

    # started -> /ɪd/, highlights "ed"
    _, _, fc_started = analyze_word_phonetics("started")
    assert fc_started is not None
    assert fc_started.suffix_type == "ed"
    assert fc_started.suffix_ipa == "/ɪd/"
    assert "started"[fc_started.letters_start : fc_started.letters_end] == "ed"


def test_s_es_suffix_pronunciation_and_clusters() -> None:
    # asks -> /s/, cluster /sks/, highlights "s"
    _, _, fc_asks = analyze_word_phonetics("asks")
    assert fc_asks is not None
    assert fc_asks.suffix_type == "s"
    assert fc_asks.suffix_ipa == "/s/"
    assert fc_asks.is_cluster is True
    assert fc_asks.cluster_ipa == "/sks/"
    assert "asks"[fc_asks.letters_start : fc_asks.letters_end] == "s"

    # sounds -> /z/, cluster /ndz/
    _, _, fc_sounds = analyze_word_phonetics("sounds")
    assert fc_sounds is not None
    assert fc_sounds.suffix_type == "s"
    assert fc_sounds.suffix_ipa == "/z/"
    assert fc_sounds.is_cluster is True

    # watches -> /ɪz/, highlights "es"
    _, _, fc_watches = analyze_word_phonetics("watches")
    assert fc_watches is not None
    assert fc_watches.suffix_type == "s"
    assert fc_watches.suffix_ipa == "/ɪz/"
    assert "watches"[fc_watches.letters_start : fc_watches.letters_end] == "es"


def test_digraphs_and_all_four_final_consonant_categories() -> None:
    cases = [
        ("watch", "/tʃ/", "sibilant", "ch"),
        ("fresh", "/ʃ/", "sibilant", "sh"),
        ("judge", "/dʒ/", "sibilant", "dge"),
        ("path", "/θ/", "fricative", "th"),
        ("laugh", "/f/", "fricative", "gh"),
        ("make", "/k/", "plosive", "ke"),
        ("morning", "/ŋ/", "nasal_lateral", "ng"),
        ("think", "/k/", "plosive", "k"),
    ]
    for word, exp_ipa, exp_cat, exp_letters in cases:
        _, _, fc = analyze_word_phonetics(word)
        assert fc is not None, f"Missing final consonant for {word}"
        assert fc.ipa == exp_ipa, f"{word}: got {fc.ipa}, want {exp_ipa}"
        assert fc.category == exp_cat
        assert word[fc.letters_start : fc.letters_end] == exp_letters, (
            f"{word}: highlighted {word[fc.letters_start:fc.letters_end]!r}, want {exp_letters!r}"
        )


def test_sentence_stress_content_vs_function_words() -> None:
    sentence = ["The", "students", "worked", "hard", "in", "the", "morning."]
    tokens = [
        WordToken(
            index=i,
            display=w,
            normalized=w,
            start_ms=i * 300,
            end_ms=(i + 1) * 300,
            sentence_index=0,
        )
        for i, w in enumerate(sentence)
    ]
    tag_sentence_stress(tokens)
    summary = enrich_words_with_phonetics(tokens)

    assert tokens[0].is_content_word is False  # The
    assert tokens[1].is_content_word is True   # students
    assert tokens[2].is_content_word is True   # worked
    assert tokens[3].is_content_word is True   # hard
    assert tokens[4].is_content_word is False  # in
    assert tokens[5].is_content_word is False  # the
    assert tokens[6].is_content_word is True   # morning.
    assert len(summary) >= 3
    assert any(item.word.lower() == "worked" for item in summary)


def test_abbreviations_and_time_letter_ipa() -> None:
    ipa_time, _, _ = analyze_word_phonetics("7:30am", "seven thirty A M")
    assert "eɪ ɛm" in ipa_time

    ipa_us, _, _ = analyze_word_phonetics("U.S.", "U S")
    assert ipa_us == "/juː ɛs/"

    ipa_uk, _, _ = analyze_word_phonetics("U.K.", "U K")
    assert ipa_uk == "/juː keɪ/"


def test_score_single_word_pronunciation_accuracy_and_diagnostics() -> None:
    from app.services.phonetics import score_single_word_pronunciation

    # Exact match -> 100%
    exact = score_single_word_pronunciation("worked", ["worked"])
    assert exact["score"] == 100
    assert exact["passed"] is True
    assert exact["best_spoken"] == "worked"
    assert exact["issues_vi"] == []

    # Homophone match -> 100%
    homophone = score_single_word_pronunciation("two", ["to"])
    assert homophone["score"] == 100
    assert homophone["passed"] is True

    # Dropped final consonant: worked -> work (missing /t/)
    dropped_ed = score_single_word_pronunciation("worked", ["work"])
    assert dropped_ed["score"] < 85
    assert dropped_ed["passed"] is False
    assert any("/t/" in issue for issue in dropped_ed["issues_vi"])

    # Dropped final /s/ in consonant cluster: asks -> ask
    dropped_s = score_single_word_pronunciation("asks", ["ask"])
    assert dropped_s["score"] < 85
    assert dropped_s["passed"] is False
    assert any("/s/" in issue for issue in dropped_s["issues_vi"])

    # Empty candidates -> score 0 with friendly prompt
    empty = score_single_word_pronunciation("important", [])
    assert empty["score"] == 0
    assert empty["passed"] is False
    assert len(empty["issues_vi"]) >= 1
