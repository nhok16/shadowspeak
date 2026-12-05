from __future__ import annotations

import re
from typing import Sequence

from app.models.schemas import ChunkInfo, TokenSpan, WordToken
from app.services.nlp_analyzer import get_spacy_nlp

_BREAK_BEFORE_WORDS = {
    # Coordinating & subordinating conjunctions
    "and", "but", "or", "so", "yet", "nor",
    "because", "although", "though", "while", "whereas", "when", "whenever",
    "if", "unless", "until", "since", "before", "after", "that", "which", "who", "where",
    # Common phrase-leading prepositions
    "in", "on", "at", "for", "with", "without", "about", "through", "during",
    "between", "among", "from", "into", "onto", "under", "over", "to", "by", "as",
}

_PUNCT_BREAK_CHARS = {",", ";", ":", "—", "–", "-"}
_RE_CLEAN = re.compile(r"[^a-z']")


def _ends_with_clause_punct(token: str) -> bool:
    stripped = token.rstrip("\"'”’)]")
    return bool(stripped) and stripped[-1] in _PUNCT_BREAK_CHARS


def _spacy_clause_break_positions(displays: list[str]) -> set[int]:
    """
    Use spaCy dependency & POS tags to detect natural English thought-group starts
    within a single sentence (relative indices 1..len(displays)-1).
    """
    nlp = get_spacy_nlp()
    if nlp is None or len(displays) <= 4:
        return set()

    sent_text = " ".join(displays)
    doc = nlp(sent_text)

    # Map char ranges of each display token
    offsets: list[tuple[int, int]] = []
    cur = 0
    for d in displays:
        offsets.append((cur, cur + len(d)))
        cur += len(d) + 1

    breaks: set[int] = set()
    for i in range(1, len(displays)):
        start, end = offsets[i]
        overlapping = [tok for tok in doc if tok.idx < end and (tok.idx + len(tok.text)) > start]
        if not overlapping:
            continue
        tok = overlapping[0]
        # Natural thought-group boundary before conjunctions, prepositional phrases, or new clauses
        if tok.pos_ in {"CCONJ", "SCONJ"}:
            breaks.add(i)
        elif tok.dep_ in {"prep", "mark", "advcl", "relcl", "cc"}:
            breaks.add(i)
        elif tok.dep_ == "aux" and tok.text.lower() == "to" and tok.head.pos_ == "VERB":
            # Infinitive phrase ("to pronounce final sounds")
            breaks.add(i)
    return breaks


def compute_thought_group_breaks(
    spans: Sequence[TokenSpan],
    target_min: int = 3,
    target_max: int = 6,
) -> list[int]:
    """
    Compute natural English thought-group chunk start indices (global word indices)
    targeting 3-6 words per chunk using punctuation + spaCy syntactic boundaries.
    """
    if not spans:
        return []

    # Group spans by sentence
    sent_groups: dict[int, list[TokenSpan]] = {}
    for sp in spans:
        sent_groups.setdefault(sp.sentence_index, []).append(sp)

    chunk_starts: list[int] = []

    for sent_idx in sorted(sent_groups):
        group = sent_groups[sent_idx]
        n = len(group)
        if n == 0:
            continue

        base_idx = group[0].index
        chunk_starts.append(base_idx)
        if n <= target_max:
            # Check if there's an explicit comma/semicolon dividing into two clean halves >= 2 words
            if n >= 5:
                for rel in range(2, n - 1):
                    if _ends_with_clause_punct(group[rel - 1].display):
                        chunk_starts.append(base_idx + rel)
                        break
            continue

        displays = [sp.display for sp in group]
        spacy_breaks = _spacy_clause_break_positions(displays)

        # Score candidate break points (higher = stronger thought-group boundary)
        punct_breaks: set[int] = set()
        lex_breaks: set[int] = set()
        for rel in range(1, n):
            if _ends_with_clause_punct(displays[rel - 1]):
                punct_breaks.add(rel)
            clean = _RE_CLEAN.sub("", displays[rel].lower())
            if clean in _BREAK_BEFORE_WORDS:
                lex_breaks.add(rel)

        # Greedy balanced segmentation keeping chunks in [target_min, target_max]
        rel_starts = [0]
        cur_start = 0

        while n - cur_start > target_max:
            remaining = n - cur_start
            # Window of valid next break points so neither current chunk nor remainder is too tiny
            lo = cur_start + target_min
            hi = min(cur_start + target_max, n - 2)
            if lo > hi:
                lo = cur_start + 2
                hi = min(cur_start + target_max, n - 1)
            if lo > hi:
                break

            # Allow breaking at punctuation slightly earlier (2 words) if natural
            early_punct = [
                r for r in range(cur_start + 2, lo)
                if r in punct_breaks and (n - r) >= target_min
            ]
            best_rel: int | None = None
            best_score = -1.0

            candidates = list(range(lo, hi + 1)) + early_punct
            ideal = cur_start + 4.5
            for r in candidates:
                score = 0.0
                if r in punct_breaks:
                    score += 10.0
                if r in spacy_breaks:
                    score += 5.0
                if r in lex_breaks:
                    score += 3.0
                # Prefer chunks close to 4-5 words and leaving >= target_min words if possible
                score -= abs(r - ideal) * 0.6
                if n - r == 1:
                    score -= 8.0
                elif n - r == 2 and r not in punct_breaks:
                    score -= 2.5
                if score > best_score:
                    best_score = score
                    best_rel = r

            if best_rel is None or best_rel <= cur_start:
                best_rel = min(cur_start + 4, n - 1)
            rel_starts.append(best_rel)
            cur_start = best_rel

        # Merge a trailing 1-word orphan back into the previous chunk unless separated by punctuation
        if len(rel_starts) >= 2 and (n - rel_starts[-1]) == 1 and rel_starts[-1] not in punct_breaks:
            rel_starts.pop()

        for r in rel_starts[1:]:
            chunk_starts.append(base_idx + r)

    return sorted(set(chunk_starts))


def normalize_custom_chunk_breaks(
    spans: Sequence[TokenSpan],
    custom_breaks: Sequence[int] | None,
) -> list[int]:
    """
    Validate and normalize user-supplied chunk break start indices.
    Always ensures every sentence starts a chunk so chunks never cross sentence boundaries.
    """
    if not spans:
        return []
    n = len(spans)
    sent_starts: set[int] = set()
    prev_sent = -1
    for sp in spans:
        if sp.sentence_index != prev_sent:
            sent_starts.add(sp.index)
            prev_sent = sp.sentence_index

    if custom_breaks is None:
        return compute_thought_group_breaks(spans)

    valid = {idx for idx in custom_breaks if 0 <= idx < n}
    valid.update(sent_starts)
    return sorted(valid)


def assign_chunks_to_words(
    words: list[WordToken],
    chunk_starts: Sequence[int],
) -> list[ChunkInfo]:
    """Assign `word.chunk_index` on every WordToken and build ChunkInfo summaries."""
    if not words:
        return []

    starts = sorted({i for i in chunk_starts if 0 <= i < len(words)})
    if not starts or starts[0] != 0:
        starts.insert(0, 0)

    chunks: list[ChunkInfo] = []
    for c_idx, s_i in enumerate(starts):
        e_i = (starts[c_idx + 1] - 1) if c_idx + 1 < len(starts) else (len(words) - 1)
        group = words[s_i : e_i + 1]
        if not group:
            continue
        for w in group:
            w.chunk_index = c_idx
        chunks.append(
            ChunkInfo(
                index=c_idx,
                sentence_index=group[0].sentence_index,
                text=" ".join(w.display for w in group),
                start_word_idx=group[0].index,
                end_word_idx=group[-1].index,
                start_ms=group[0].start_ms,
                end_ms=group[-1].end_ms,
            )
        )
    return chunks
