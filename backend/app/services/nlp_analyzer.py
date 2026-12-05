from __future__ import annotations

import logging
import re
from typing import Any

from app.models.schemas import WordToken

logger = logging.getLogger(__name__)

_nlp_model: Any = None
_nlp_load_failed = False

_CONTENT_POS = {"NOUN", "PROPN", "VERB", "ADJ", "ADV", "NUM", "INTJ"}
_FUNCTION_WORDS_FALLBACK = {
    "a", "an", "the", "of", "to", "in", "on", "at", "for", "with", "by", "from", "about",
    "into", "over", "after", "under", "between", "through", "as", "and", "or", "but", "nor",
    "so", "yet", "if", "than", "that", "which", "who", "whom", "whose", "while", "when",
    "i", "me", "my", "mine", "you", "your", "yours", "he", "him", "his", "she", "her", "hers",
    "it", "its", "we", "us", "our", "ours", "they", "them", "their", "theirs",
    "am", "is", "are", "was", "were", "be", "been", "being",
    "have", "has", "had", "do", "does", "did",
    "will", "would", "shall", "should", "can", "could", "may", "might", "must",
    "this", "these", "those", "there", "here",
}
_STRESSED_NEGATIVES = {
    "not", "no", "never", "none", "nothing", "nobody", "nowhere", "neither", "cannot",
    "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "couldn't",
    "shouldn't", "isn't", "aren't", "wasn't", "weren't", "haven't", "hasn't", "hadn't",
}
_WH_STRESSED = {"what", "where", "why", "how", "which", "whose"}
_RE_CLEAN = re.compile(r"[^a-z']")


def get_spacy_nlp() -> Any:
    """Lazily load spaCy en_core_web_sm once and cache it."""
    global _nlp_model, _nlp_load_failed
    if _nlp_load_failed:
        return None
    if _nlp_model is None:
        try:
            import spacy

            _nlp_model = spacy.load("en_core_web_sm", disable=["ner", "lemmatizer"])
        except Exception as exc:
            logger.warning("spaCy en_core_web_sm unavailable (%s); using lexicon POS fallback.", exc)
            _nlp_load_failed = True
            return None
    return _nlp_model


def _fallback_pos_and_content(word_display: str) -> tuple[str, bool]:
    clean = _RE_CLEAN.sub("", word_display.lower())
    if not clean:
        return "NUM", True
    if clean in _STRESSED_NEGATIVES:
        return "ADV", True
    if clean in _FUNCTION_WORDS_FALLBACK:
        return "FUNC", False
    return "CONTENT", True


def tag_sentence_stress(words: list[WordToken]) -> None:
    """
    Tag each WordToken with POS and `is_content_word` using spaCy (with lexicon fallback)
    to power English stress-timed rhythm highlighting and prosody enhancement.
    """
    if not words:
        return

    nlp = get_spacy_nlp()
    if nlp is None:
        for w in words:
            w.pos, w.is_content_word = _fallback_pos_and_content(w.display)
        return

    # Group tokens by sentence so spaCy gets full syntactic context
    sent_groups: dict[int, list[WordToken]] = {}
    for w in words:
        sent_groups.setdefault(w.sentence_index, []).append(w)

    for group in sent_groups.values():
        sent_text = " ".join(w.display for w in group)
        doc = nlp(sent_text)

        # Build char offsets for each WordToken inside sent_text
        offsets: list[tuple[int, int]] = []
        cursor = 0
        for w in group:
            start = cursor
            end = cursor + len(w.display)
            offsets.append((start, end))
            cursor = end + 1

        for w, (start, end) in zip(group, offsets):
            clean = _RE_CLEAN.sub("", w.display.lower())
            # Currency / numeric tokens like "$5", "50%", "2025" are always content words
            if any(ch.isdigit() for ch in w.display):
                w.pos = "NUM"
                w.is_content_word = True
                continue
            if clean in _STRESSED_NEGATIVES:
                w.pos = "ADV"
                w.is_content_word = True
                continue

            overlapping = [
                tok for tok in doc if tok.idx < end and (tok.idx + len(tok.text)) > start and not tok.is_punct
            ]
            if not overlapping:
                w.pos, w.is_content_word = _fallback_pos_and_content(w.display)
                continue

            # If any sub-token is a content POS (e.g. contractions or hyphenated words), mark content
            primary_tok = overlapping[0]
            w.pos = primary_tok.pos_
            if any(tok.pos_ in _CONTENT_POS for tok in overlapping):
                w.is_content_word = True
            elif clean in _WH_STRESSED and primary_tok.i == 0:
                w.is_content_word = True
            else:
                w.is_content_word = False
