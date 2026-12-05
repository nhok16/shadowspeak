from __future__ import annotations

import re
from dataclasses import dataclass
from difflib import SequenceMatcher

from app.models.schemas import NormalizeResponse, TokenSpan

_ONES = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
    "seventeen", "eighteen", "nineteen",
]
_TENS = [
    "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
]
_SCALES = [
    (1_000_000_000_000, "trillion"),
    (1_000_000_000, "billion"),
    (1_000_000, "million"),
    (1_000, "thousand"),
]

_ORDINAL_SPECIAL = {
    "one": "first",
    "two": "second",
    "three": "third",
    "five": "fifth",
    "eight": "eighth",
    "nine": "ninth",
    "twelve": "twelfth",
}

_CURRENCY_MAP = {
    "$": ("dollar", "dollars", "cent", "cents"),
    "€": ("euro", "euros", "cent", "cents"),
    "£": ("pound", "pounds", "penny", "pence"),
    "¥": ("yen", "yen", "", ""),
}

_MAGNITUDE_SUFFIX = {
    "k": "thousand",
    "m": "million",
    "b": "billion",
    "t": "trillion",
}

# Abbreviations with periods that must NOT split sentences
_ABBREVIATIONS: dict[str, str] = {
    "mr.": "Mister",
    "mrs.": "Missus",
    "ms.": "Miz",
    "dr.": "Doctor",
    "prof.": "Professor",
    "sr.": "Senior",
    "jr.": "Junior",
    "st.": "Saint",
    "vs.": "versus",
    "etc.": "et cetera",
    "e.g.": "for example",
    "i.e.": "that is",
    "approx.": "approximately",
    "dept.": "Department",
    "inc.": "Incorporated",
    "ltd.": "Limited",
    "no.": "number",
    "u.s.": "U S",
    "u.s.a.": "U S A",
    "u.k.": "U K",
    "a.m.": "A M",
    "p.m.": "P M",
    "jan.": "January",
    "feb.": "February",
    "mar.": "March",
    "apr.": "April",
    "aug.": "August",
    "sept.": "September",
    "oct.": "October",
    "nov.": "November",
    "dec.": "December",
}

_SYMBOLS: dict[str, str] = {
    "&": "and",
    "+": "plus",
    "=": "equals",
    "@": "at",
}

_RE_CURRENCY = re.compile(
    r"^([$€£¥])(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?([kKmMbBtT])?$"
)
_RE_PERCENT = re.compile(r"^(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?%$")
_RE_ORDINAL = re.compile(r"^(\d+)(st|nd|rd|th)$", re.IGNORECASE)
_RE_TIME = re.compile(r"^(\d{1,2}):(\d{2})(a\.?m\.?|p\.?m\.?)?$", re.IGNORECASE)
_RE_NUMBER = re.compile(r"^-?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d+))?$")
_RE_WORD_SPLIT = re.compile(r"[A-Za-z0-9']+")

_LEADING_PUNCT = "\"'“‘([{"
_TRAILING_PUNCT = "\"'”’)]},;:!?."


def int_to_words(n: int) -> str:
    """Convert an integer into spoken English words."""
    if n < 0:
        return f"minus {int_to_words(-n)}"
    if n < 20:
        return _ONES[n]
    if n < 100:
        tens, rem = divmod(n, 10)
        return _TENS[tens] if rem == 0 else f"{_TENS[tens]} {_ONES[rem]}"
    if n < 1000:
        hundreds, rem = divmod(n, 100)
        base = f"{_ONES[hundreds]} hundred"
        return base if rem == 0 else f"{base} {int_to_words(rem)}"

    parts: list[str] = []
    rem = n
    for value, label in _SCALES:
        if rem >= value:
            count, rem = divmod(rem, value)
            parts.append(f"{int_to_words(count)} {label}")
    if rem > 0:
        parts.append(int_to_words(rem))
    return " ".join(parts)


def decimal_to_words(int_part: int, frac_str: str) -> str:
    digits = " ".join(_ONES[int(ch)] for ch in frac_str)
    return f"{int_to_words(int_part)} point {digits}"


def ordinal_to_words(n: int) -> str:
    words = int_to_words(n).split()
    last = words[-1]
    if last in _ORDINAL_SPECIAL:
        words[-1] = _ORDINAL_SPECIAL[last]
    elif last.endswith("y"):
        words[-1] = last[:-1] + "ieth"
    else:
        words[-1] = last + "th"
    return " ".join(words)


def year_to_words(year: int) -> str:
    if year == 2000:
        return "two thousand"
    if 2001 <= year <= 2009:
        return f"two thousand {_ONES[year - 2000]}"
    century, rem = divmod(year, 100)
    if rem == 0:
        return f"{int_to_words(century)} hundred"
    if rem < 10:
        return f"{int_to_words(century)} oh {_ONES[rem]}"
    return f"{int_to_words(century)} {int_to_words(rem)}"


def _strip_outer_punct(token: str) -> tuple[str, str, str]:
    """Split leading/trailing punctuation while keeping abbreviation dots and currency symbols."""
    lead_i = 0
    while lead_i < len(token) and token[lead_i] in _LEADING_PUNCT:
        lead_i += 1
    leading = token[:lead_i]
    rest = token[lead_i:]

    # Keep known abbreviation trailing period intact (e.g. "Dr.", "e.g.", "U.S.")
    lower_rest = rest.lower()
    if lower_rest in _ABBREVIATIONS:
        return leading, rest, ""
    if len(rest) > 1 and rest[-1] in ",;:!?" and rest[:-1].lower() in _ABBREVIATIONS:
        return leading, rest[:-1], rest[-1]

    trail_i = len(rest)
    while trail_i > 0 and rest[trail_i - 1] in _TRAILING_PUNCT:
        # Don't strip a period if doing so creates a known abbreviation
        candidate = rest[:trail_i]
        if candidate.lower() in _ABBREVIATIONS:
            break
        trail_i -= 1
    core = rest[:trail_i]
    trailing = rest[trail_i:]
    return leading, core, trailing


def _normalize_core(core: str) -> tuple[str, bool]:
    """Return (normalized_core, changed)."""
    if not core:
        return core, False

    lower = core.lower()
    if lower in _ABBREVIATIONS:
        return _ABBREVIATIONS[lower], True

    if core in _SYMBOLS:
        return _SYMBOLS[core], True

    # Currency: $5, $12.50, $3.5M, €100
    m = _RE_CURRENCY.match(core)
    if m:
        sym, int_s, frac_s, mag = m.groups()
        sing, plur, sub_sing, sub_plur = _CURRENCY_MAP[sym]
        int_val = int(int_s.replace(",", ""))
        if mag:
            mag_word = _MAGNITUDE_SUFFIX[mag.lower()]
            num_words = decimal_to_words(int_val, frac_s) if frac_s else int_to_words(int_val)
            return f"{num_words} {mag_word} {plur}", True
        if frac_s and sub_sing:
            cents = int(frac_s[:2].ljust(2, "0"))
            unit = sing if int_val == 1 else plur
            sub_unit = sub_sing if cents == 1 else sub_plur
            if int_val == 0 and cents > 0:
                return f"{int_to_words(cents)} {sub_unit}", True
            if cents == 0:
                return f"{int_to_words(int_val)} {unit}", True
            return f"{int_to_words(int_val)} {unit} and {int_to_words(cents)} {sub_unit}", True
        if frac_s:
            return f"{decimal_to_words(int_val, frac_s)} {plur}", True
        unit = sing if int_val == 1 else plur
        return f"{int_to_words(int_val)} {unit}", True

    # Percentage: 50%, 3.5%
    m = _RE_PERCENT.match(core)
    if m:
        int_s, frac_s = m.groups()
        int_val = int(int_s.replace(",", ""))
        num_words = decimal_to_words(int_val, frac_s) if frac_s else int_to_words(int_val)
        return f"{num_words} percent", True

    # Ordinal: 1st, 22nd
    m = _RE_ORDINAL.match(core)
    if m:
        return ordinal_to_words(int(m.group(1))), True

    # Time: 7:30, 8:00, 9:05am
    m = _RE_TIME.match(core)
    if m:
        hour_s, min_s, meridiem = m.groups()
        hour = int(hour_s)
        minute = int(min_s)
        if 0 <= hour <= 24 and 0 <= minute <= 59:
            h_word = int_to_words(hour)
            if minute == 0:
                base = f"{h_word} o'clock" if not meridiem else h_word
            elif minute < 10:
                base = f"{h_word} oh {_ONES[minute]}"
            else:
                base = f"{h_word} {int_to_words(minute)}"
            if meridiem:
                mer = "A M" if meridiem.lower().startswith("a") else "P M"
                return f"{base} {mer}", True
            return base, True

    # Plain number / decimal / year
    m = _RE_NUMBER.match(core)
    if m:
        is_neg = core.startswith("-")
        int_s, frac_s = m.groups()
        has_comma = "," in int_s
        int_val = int(int_s.replace(",", ""))
        if frac_s:
            spoken = decimal_to_words(int_val, frac_s)
        elif not is_neg and not has_comma and len(int_s) == 4 and 1900 <= int_val <= 2099:
            spoken = year_to_words(int_val)
        else:
            spoken = int_to_words(int_val)
        if is_neg:
            spoken = f"minus {spoken}"
        return spoken, True

    # Slash between two alphabetic words (e.g. "and/or", "yes/no")
    if "/" in core and not core.startswith("http"):
        parts = [p for p in core.split("/") if p]
        if len(parts) == 2 and all(p.isalpha() for p in parts):
            return f"{parts[0]} or {parts[1]}", True

    return core, False


def _is_sentence_ender(core: str, trailing: str) -> bool:
    if any(ch in trailing for ch in ".!?"):
        return True
    # Abbreviations like "etc." or "U.S." inside a sentence shouldn't end unless followed by sentence-end punct
    if core.lower() in _ABBREVIATIONS:
        return False
    return False


def _extract_norm_words(text: str) -> list[str]:
    return _RE_WORD_SPLIT.findall(text)


def normalize_text(text: str) -> NormalizeResponse:
    """Normalize English text for TTS and produce exact original<->normalized token spans."""
    cleaned = text.strip()
    paragraphs = [p.strip() for p in re.split(r"\r?\n+", cleaned) if p.strip()]

    spans: list[TokenSpan] = []
    norm_paragraphs: list[str] = []
    sentence_idx = 0
    changed_count = 0

    for p_idx, para in enumerate(paragraphs):
        raw_tokens = para.split()
        norm_para_tokens: list[str] = []

        for t_idx, raw_tok in enumerate(raw_tokens):
            leading, core, trailing = _strip_outer_punct(raw_tok)
            norm_core, changed = _normalize_core(core)

            # Attach punctuation cleanly so TTS gets natural intonation pauses
            norm_piece = f"{leading}{norm_core}{trailing}"
            norm_para_tokens.append(norm_piece)

            norm_words = _extract_norm_words(norm_core)
            if not norm_words:
                # Standalone punctuation token like "—" or "..."
                norm_words = []

            is_last_in_para = t_idx == len(raw_tokens) - 1
            para_break = is_last_in_para and p_idx < len(paragraphs) - 1

            if changed:
                changed_count += 1

            spans.append(
                TokenSpan(
                    index=len(spans),
                    display=raw_tok,
                    normalized=norm_piece,
                    norm_words=norm_words,
                    changed=changed,
                    sentence_index=sentence_idx,
                    paragraph_break_after=para_break,
                )
            )

            if _is_sentence_ender(core, trailing) or is_last_in_para:
                if not (is_last_in_para and p_idx == len(paragraphs) - 1):
                    sentence_idx += 1

        norm_paragraphs.append(" ".join(norm_para_tokens))

    normalized_text = "\n\n".join(norm_paragraphs)
    return NormalizeResponse(
        original_text=cleaned,
        normalized_text=normalized_text,
        spans=spans,
        changed_count=changed_count,
        word_count=len(spans),
        char_count=len(cleaned),
    )


def reconcile_edited_normalization(
    original_text: str,
    edited_normalized_text: str,
) -> NormalizeResponse:
    """Rebuild TokenSpans when the user manually edits the normalized preview text."""
    base = normalize_text(original_text)
    if edited_normalized_text.strip() == base.normalized_text.strip():
        return base

    # Flatten auto-normalized words alongside their owning span index
    auto_words: list[tuple[str, int]] = []
    for span in base.spans:
        for w in span.norm_words:
            auto_words.append((w.lower(), span.index))

    edited_words = _extract_norm_words(edited_normalized_text)
    edited_lower = [w.lower() for w in edited_words]
    auto_lower = [w for w, _ in auto_words]

    # Map each span to the edited words corresponding to it via SequenceMatcher
    span_words: dict[int, list[str]] = {s.index: [] for s in base.spans}
    matcher = SequenceMatcher(None, auto_lower, edited_lower, autojunk=False)

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for a_idx, e_idx in zip(range(i1, i2), range(j1, j2)):
                span_words[auto_words[a_idx][1]].append(edited_words[e_idx])
        elif tag == "replace":
            if i1 < len(auto_words):
                owner = auto_words[i1][1]
                # Distribute across spans if same length, else attach to starting span
                affected_spans = list(dict.fromkeys(auto_words[k][1] for k in range(i1, i2)))
                if len(affected_spans) == (j2 - j1):
                    for sp_idx, e_idx in zip(affected_spans, range(j1, j2)):
                        span_words[sp_idx].append(edited_words[e_idx])
                else:
                    span_words[owner].extend(edited_words[j1:j2])
        elif tag == "insert":
            target_span = (
                auto_words[min(i1, len(auto_words) - 1)][1]
                if auto_words
                else 0
            )
            if target_span in span_words:
                span_words[target_span].extend(edited_words[j1:j2])

    # If user substantially rewrote normalized text, fall back to tokenizing edited text directly
    if not any(span_words.values()):
        return normalize_text(edited_normalized_text)

    updated_spans: list[TokenSpan] = []
    changed_count = 0
    for span in base.spans:
        words_for_span = span_words[span.index]
        norm_str = " ".join(words_for_span) if words_for_span else span.normalized
        is_changed = norm_str.lower() != span.display.strip(_LEADING_PUNCT + _TRAILING_PUNCT).lower()
        if is_changed:
            changed_count += 1
        updated_spans.append(
            span.model_copy(
                update={
                    "normalized": norm_str,
                    "norm_words": words_for_span,
                    "changed": is_changed,
                }
            )
        )

    return NormalizeResponse(
        original_text=original_text.strip(),
        normalized_text=edited_normalized_text.strip(),
        spans=updated_spans,
        changed_count=changed_count,
        word_count=len(updated_spans),
        char_count=len(original_text.strip()),
    )
