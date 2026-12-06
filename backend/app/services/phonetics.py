from __future__ import annotations

import logging
import re
from functools import lru_cache
from typing import Any, Sequence

from app.models.schemas import (
    FinalConsonantCategory,
    FinalConsonantInfo,
    FinalConsonantSummaryItem,
    WordToken,
)

logger = logging.getLogger(__name__)

# ARPAbet vowel -> IPA (distinguishing unstressed AH0/ER0 schwa vs stressed)
_VOWEL_IPA: dict[str, str] = {
    "AA": "ɑː",
    "AE": "æ",
    "AH": "ʌ",
    "AO": "ɔː",
    "AW": "aʊ",
    "AY": "aɪ",
    "EH": "ɛ",
    "ER": "ɜːr",
    "EY": "eɪ",
    "IH": "ɪ",
    "IY": "iː",
    "OW": "oʊ",
    "OY": "ɔɪ",
    "UH": "ʊ",
    "UW": "uː",
}

_CONSONANT_IPA: dict[str, str] = {
    "B": "b",
    "CH": "tʃ",
    "D": "d",
    "DH": "ð",
    "F": "f",
    "G": "ɡ",
    "HH": "h",
    "JH": "dʒ",
    "K": "k",
    "L": "l",
    "M": "m",
    "N": "n",
    "NG": "ŋ",
    "P": "p",
    "R": "r",
    "S": "s",
    "SH": "ʃ",
    "T": "t",
    "TH": "θ",
    "V": "v",
    "W": "w",
    "Y": "j",
    "Z": "z",
    "ZH": "ʒ",
}

# Valid English syllable onsets (Maximum Onset Principle)
_VALID_ONSETS: set[tuple[str, ...]] = {
    ("P", "L"), ("P", "R"), ("P", "Y"),
    ("B", "L"), ("B", "R"), ("B", "Y"),
    ("T", "R"), ("T", "W"), ("T", "Y"),
    ("D", "R"), ("D", "W"), ("D", "Y"),
    ("K", "L"), ("K", "R"), ("K", "W"), ("K", "Y"),
    ("G", "L"), ("G", "R"), ("G", "W"),
    ("F", "L"), ("F", "R"), ("F", "Y"),
    ("V", "Y"),
    ("TH", "R"), ("TH", "W"),
    ("S", "P"), ("S", "T"), ("S", "K"), ("S", "M"), ("S", "N"), ("S", "L"), ("S", "W"), ("S", "F"),
    ("SH", "R"),
    ("S", "P", "L"), ("S", "P", "R"), ("S", "T", "R"), ("S", "K", "R"), ("S", "K", "W"),
}

# 18 target final consonants for Vietnamese learners grouped into 4 visual categories
_FINAL_CONSONANT_META: dict[str, tuple[FinalConsonantCategory, bool, str]] = {
    # Plosives (Âm bật — dễ bị người Việt nuốt hoặc không bật hơi)
    "T": ("plosive", True, "Đặt đầu lưỡi sau răng cửa trên, chặn hơi rồi bật nhẹ ra /t/."),
    "D": ("plosive", True, "Vị trí lưỡi giống /t/ nhưng rung dây thanh, nhả nhẹ âm /d/ ở cuối."),
    "K": ("plosive", True, "Nâng gốc lưỡi chạm vòm mềm rồi bật hơi gọn /k/."),
    "P": ("plosive", True, "Mím hai môi nhẹ rồi bật hơi ra, không rung cổ họng /p/."),
    "B": ("plosive", True, "Mím hai môi, rung nhẹ cổ họng rồi mở nhẹ /b/."),
    "G": ("plosive", True, "Nâng gốc lưỡi như /k/ nhưng rung cổ họng, thả nhẹ /ɡ/."),
    # Sibilants & Affricates (Âm gió & tắc-xát)
    "S": ("sibilant", False, "Khép nhẹ răng, đẩy luồng gió mảnh qua khe răng /s/ (không rung)."),
    "Z": ("sibilant", False, "Giống /s/ nhưng rung dây thanh như tiếng ong vo ve /z/."),
    "SH": ("sibilant", False, "Chu tròn môi nhẹ, đẩy hơi dài và dày /ʃ/."),
    "CH": ("sibilant", False, "Chu môi, bật dứt khoát âm tắc kèm gió mạnh /tʃ/."),
    "JH": ("sibilant", False, "Chu môi như /tʃ/ nhưng có rung cổ họng /dʒ/."),
    # Fricatives (Âm xát răng-môi)
    "TH": ("fricative", False, "Đặt nhẹ đầu lưỡi giữa hai hàm răng và thổi hơi /θ/ (không rung)."),
    "DH": ("fricative", False, "Đặt đầu lưỡi giữa hai răng như /θ/ nhưng rung cổ họng /ð/."),
    "F": ("fricative", False, "Răng cửa trên chạm nhẹ môi dưới, thổi hơi ra /f/."),
    "V": ("fricative", False, "Răng cửa trên chạm môi dưới như /f/ và rung cổ họng /v/."),
    # Nasals & Lateral (Âm mũi & âm L)
    "M": ("nasal_lateral", False, "Khép kín hai môi và ngân nhẹ qua mũi /m/."),
    "N": ("nasal_lateral", False, "Đầu lưỡi chạm lợi trên, ngân âm qua mũi /n/."),
    "NG": ("nasal_lateral", False, "Nâng gốc lưỡi chạm vòm mềm, ngân qua mũi /ŋ/ (như 'ng' cuối)."),
    "L": ("nasal_lateral", False, "Đưa đầu lưỡi chạm nhẹ lợi trên ở cuối từ để tạo 'dark L' /l/."),
}

# Orthographic tail patterns ordered from longest/most-specific to shortest per final ARPAbet phone
_TAIL_PATTERNS: dict[str, tuple[str, ...]] = {
    "T": ("ght", "tte", "te", "tt", "bt", "pt", "ed", "t"),
    "D": ("dde", "de", "dd", "ed", "d"),
    "K": ("que", "cke", "ck", "ke", "ch", "lk", "k", "c", "x"),
    "P": ("ppe", "pe", "pp", "p"),
    "B": ("bbe", "be", "bb", "b"),
    "G": ("gue", "gge", "gg", "ge", "g"),
    "S": ("sse", "ce", "se", "ss", "sc", "x", "s"),
    "Z": ("zze", "ze", "se", "zz", "es", "s", "z"),
    "SH": ("sh", "che", "ch"),
    "CH": ("ch", "tch"),  # "watch" -> "ch" per prompt example ("wat**ch**")
    "JH": ("dge", "ge", "j"),
    "TH": ("th",),
    "DH": ("the", "th"),
    "F": ("gh", "ph", "ffe", "fe", "ff", "f"),
    "V": ("ve", "v", "f"),
    "M": ("mb", "mn", "me", "mm", "m"),
    "N": ("nne", "ne", "nn", "gn", "kn", "n"),
    "NG": ("ngue", "ng", "n"),
    "L": ("lle", "le", "ll", "l"),
}

# Non-suffix words ending in -ed or -s that should NOT get grammatical suffix badges
_NON_ED_SUFFIX_WORDS = {
    "bed", "red", "fed", "led", "wed", "shed", "fled", "sled", "bled", "bred", "sped",
    "need", "seed", "feed", "weed", "deed", "heed", "speed", "bleed", "breed", "greed",
    "hundred", "sacred", "wicked", "naked", "beloved", "hatred", "kindred",
}
_NON_S_SUFFIX_WORDS = {
    "is", "as", "us", "was", "has", "his", "this", "thus", "yes", "bus", "gas", "plus",
    "lens", "news", "series", "species", "focus", "campus", "status", "virus", "minus",
    "always", "perhaps", "sometimes", "towards", "across", "class", "glass", "grass",
    "pass", "less", "mess", "boss", "loss", "miss", "kiss", "dress", "press", "stress",
    "process", "success", "business", "fitness", "illness", "darkness", "happiness",
}

_RE_ALPHA_WORD = re.compile(r"[A-Za-z']+")
_RE_VOWEL_CLUSTER = re.compile(r"[aeiouy]+", re.IGNORECASE)

# Spoken letter names for spelled-out abbreviations (e.g. "A M", "P M", "U S", "U K")
_LETTER_NAME_ARPABET: dict[str, tuple[str, ...]] = {
    "A": ("EY1",), "B": ("B", "IY1"), "C": ("S", "IY1"), "D": ("D", "IY1"),
    "E": ("IY1",), "F": ("EH1", "F"), "G": ("JH", "IY1"), "H": ("EY1", "CH"),
    "I": ("AY1",), "J": ("JH", "EY1"), "K": ("K", "EY1"), "L": ("EH1", "L"),
    "M": ("EH1", "M"), "N": ("EH1", "N"), "O": ("OW1",), "P": ("P", "IY1"),
    "Q": ("K", "Y", "UW1"), "R": ("AA1", "R"), "S": ("EH1", "S"), "T": ("T", "IY1"),
    "U": ("Y", "UW1"), "V": ("V", "IY1"), "W": ("D", "AH1", "B", "AH0", "L", "Y", "UW0"),
    "X": ("EH1", "K", "S"), "Y": ("W", "AY1"), "Z": ("Z", "IY1"),
}

_cmu_dict: dict[str, list[list[str]]] | None = None
_g2p_instance: Any = None
_g2p_failed = False


def _get_cmudict() -> dict[str, list[list[str]]]:
    global _cmu_dict
    if _cmu_dict is None:
        import cmudict

        _cmu_dict = cmudict.dict()
    return _cmu_dict


def _get_g2p() -> Any:
    global _g2p_instance, _g2p_failed
    if _g2p_failed:
        return None
    if _g2p_instance is None:
        try:
            from g2p_en import G2p

            _g2p_instance = G2p()
            # Test a quick call to verify NLTK resources are present
            _g2p_instance("test")
        except Exception as exc:
            logger.info("g2p_en unavailable (%s); using built-in rule fallback for OOV words.", exc)
            _g2p_failed = True
            return None
    return _g2p_instance


def _rule_based_oov_arpabet(word: str) -> list[str]:
    """Deterministic lightweight fallback ARPAbet guesser if both CMUdict and g2p_en miss a word."""
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return []
    digraphs = [
        ("tion", ["SH", "AH0", "N"]),
        ("sion", ["ZH", "AH0", "N"]),
        ("igh", ["AY1"]),
        ("tch", ["CH"]),
        ("dge", ["JH"]),
        ("ing", ["IH0", "NG"]),
        ("ch", ["CH"]),
        ("sh", ["SH"]),
        ("th", ["TH"]),
        ("ph", ["F"]),
        ("ng", ["NG"]),
        ("ck", ["K"]),
        ("ee", ["IY1"]),
        ("ea", ["IY1"]),
        ("oo", ["UW1"]),
        ("ou", ["AW1"]),
        ("ow", ["OW1"]),
        ("ai", ["EY1"]),
        ("ay", ["EY1"]),
        ("oi", ["OY1"]),
        ("oy", ["OY1"]),
    ]
    singles = {
        "a": ["AE1"], "b": ["B"], "c": ["K"], "d": ["D"], "e": ["EH1"],
        "f": ["F"], "g": ["G"], "h": ["HH"], "i": ["IH1"], "j": ["JH"],
        "k": ["K"], "l": ["L"], "m": ["M"], "n": ["N"], "o": ["AA1"],
        "p": ["P"], "q": ["K"], "r": ["R"], "s": ["S"], "t": ["T"],
        "u": ["AH1"], "v": ["V"], "w": ["W"], "x": ["K", "S"], "y": ["IY0"], "z": ["Z"],
    }
    phones: list[str] = []
    i = 0
    has_primary = False
    while i < len(w):
        # Silent trailing e
        if i == len(w) - 1 and w[i] == "e" and len(w) > 2 and phones:
            break
        matched = False
        for pat, arp in digraphs:
            if w.startswith(pat, i):
                for p in arp:
                    if p[-1] == "1":
                        if has_primary:
                            p = p[:-1] + "0"
                        else:
                            has_primary = True
                    phones.append(p)
                i += len(pat)
                matched = True
                break
        if matched:
            continue
        for p in singles.get(w[i], []):
            if p[-1] == "1":
                if has_primary:
                    p = p[:-1] + "0"
                else:
                    has_primary = True
            phones.append(p)
        i += 1
    return phones


@lru_cache(maxsize=16384)
def lookup_arpabet(word: str) -> tuple[str, ...]:
    """Look up ARPAbet phoneme sequence for a single English word via CMUdict -> g2p_en -> rules."""
    cleaned = word.strip().lower()
    if not cleaned:
        return ()

    cmu = _get_cmudict()
    if cleaned in cmu and cmu[cleaned]:
        return tuple(cmu[cleaned][0])

    # Try stripping trailing possessive 's (e.g. "lin's")
    if cleaned.endswith("'s") and len(cleaned) > 2:
        base = cleaned[:-2]
        if base in cmu and cmu[base]:
            base_phones = list(cmu[base][0])
            last_p = re.sub(r"\d$", "", base_phones[-1])
            if last_p in {"S", "Z", "SH", "ZH", "CH", "JH"}:
                base_phones.extend(["IH0", "Z"])
            elif last_p in {"P", "T", "K", "F", "TH"}:
                base_phones.append("S")
            else:
                base_phones.append("Z")
            return tuple(base_phones)

    # Try g2p_en fallback
    g2p = _get_g2p()
    if g2p is not None:
        try:
            raw = [p for p in g2p(cleaned) if p.strip() and p[0].isalpha()]
            if raw:
                return tuple(raw)
        except Exception:
            pass

    return tuple(_rule_based_oov_arpabet(cleaned))


def _is_vowel(phone: str) -> bool:
    return bool(phone) and phone[-1] in "012"


def _strip_stress(phone: str) -> str:
    return phone[:-1] if phone and phone[-1] in "012" else phone


def _phone_to_ipa(phone: str) -> str:
    if _is_vowel(phone):
        base, stress = phone[:-1], phone[-1]
        if base == "AH" and stress == "0":
            return "ə"
        if base == "ER" and stress == "0":
            return "ɚ"
        return _VOWEL_IPA.get(base, base.lower())
    return _CONSONANT_IPA.get(phone, phone.lower())


def syllabify_arpabet(phones: tuple[str, ...] | list[str]) -> list[tuple[int, list[str]]]:
    """
    Split ARPAbet phonemes into syllables using Maximum Onset Principle.
    Returns list of (stress_level: 0|1|2, syllable_phones).
    """
    vowel_positions = [i for i, p in enumerate(phones) if _is_vowel(p)]
    if not vowel_positions:
        return [(0, list(phones))] if phones else []

    # Determine syllable start index for each vowel
    syl_starts = [0]
    for k in range(1, len(vowel_positions)):
        prev_v = vowel_positions[k - 1]
        curr_v = vowel_positions[k]
        inter = [_strip_stress(p) for p in phones[prev_v + 1 : curr_v]]
        onset_len = 0
        # Find longest valid English onset at end of inter-vocalic consonants
        if len(inter) >= 3 and tuple(inter[-3:]) in _VALID_ONSETS:
            onset_len = 3
        elif len(inter) >= 2 and tuple(inter[-2:]) in _VALID_ONSETS:
            onset_len = 2
        elif len(inter) >= 1:
            onset_len = 1
        syl_starts.append(curr_v - onset_len)

    syllables: list[tuple[int, list[str]]] = []
    for k, start in enumerate(syl_starts):
        end = syl_starts[k + 1] if k + 1 < len(syl_starts) else len(phones)
        seg = list(phones[start:end])
        v_phone = phones[vowel_positions[k]]
        stress = int(v_phone[-1]) if v_phone[-1].isdigit() else 0
        syllables.append((stress, seg))
    return syllables


def arpabet_to_ipa(phones: tuple[str, ...] | list[str]) -> tuple[str, int, int]:
    """
    Convert ARPAbet sequence to standard IPA with primary (ˈ) and secondary (ˌ) stress marks.
    Returns (ipa_string_without_slashes, primary_syllable_index, total_syllables).
    """
    if not phones:
        return "", -1, 0
    syllables = syllabify_arpabet(phones)
    total = len(syllables)
    primary_idx = -1
    parts: list[str] = []

    for idx, (stress, seg) in enumerate(syllables):
        if stress == 1 and primary_idx == -1:
            primary_idx = idx
        ipa_seg = "".join(_phone_to_ipa(p) for p in seg)
        if total > 1:
            if stress == 1:
                parts.append("ˈ" + ipa_seg)
            elif stress == 2:
                parts.append("ˌ" + ipa_seg)
            else:
                parts.append(ipa_seg)
        else:
            parts.append(ipa_seg)

    return "".join(parts), primary_idx, total


def find_stressed_orthographic_span(
    display_word: str,
    primary_syl_idx: int,
    total_syllables: int,
) -> tuple[int, int] | None:
    """
    Map the primary-stressed syllable index onto the character span [start, end]
    inside `display_word` so the UI can bold the stressed syllable in English spelling.
    """
    if total_syllables < 2 or primary_syl_idx < 0:
        return None

    m = _RE_ALPHA_WORD.search(display_word)
    if not m:
        return None
    word_start, word_end = m.start(), m.end()
    core = display_word[word_start:word_end]
    if len(core) < 4 or "'" in core:
        return None

    # Find vowel nuclei (ignoring silent final 'e' when other vowels exist)
    nuclei = [(vm.start(), vm.end()) for vm in _RE_VOWEL_CLUSTER.finditer(core)]
    if len(nuclei) > 1 and core.lower().endswith("e") and not core.lower().endswith("le"):
        if nuclei[-1][1] == len(core) and nuclei[-1][0] == len(core) - 1:
            nuclei.pop()

    if not nuclei:
        return None

    # Map phonetic syllable index proportionally onto orthographic vowel nuclei
    if len(nuclei) == total_syllables:
        n_idx = primary_syl_idx
    else:
        ratio = primary_syl_idx / max(1, total_syllables - 1)
        n_idx = min(len(nuclei) - 1, round(ratio * (len(nuclei) - 1)))

    # Expand around the nucleus to cover onset/coda characters of that syllable
    v_start, v_end = nuclei[n_idx]
    prev_v_end = nuclei[n_idx - 1][1] if n_idx > 0 else 0
    next_v_start = nuclei[n_idx + 1][0] if n_idx + 1 < len(nuclei) else len(core)

    # Start of syllable: take up to 1-2 consonant onset letters before the vowel
    gap_before = v_start - prev_v_end
    if n_idx == 0:
        span_start = 0
    elif gap_before <= 1:
        span_start = prev_v_end
    else:
        span_start = v_start - 1

    # End of syllable: take coda letters before the next syllable's onset
    gap_after = next_v_start - v_end
    if n_idx == len(nuclei) - 1:
        span_end = len(core)
    elif gap_after <= 1:
        span_end = v_end
    else:
        span_end = next_v_start - 1

    if span_start == 0 and span_end == len(core):
        return None
    return (word_start + span_start, word_start + span_end)


def _locate_ending_letters(
    display_word: str,
    final_phone: str,
    suffix_type: str | None,
    suffix_ipa: str | None,
) -> tuple[int, int]:
    """Locate the exact [start, end) character span inside `display_word` for the final consonant."""
    # Find the rightmost alphabetic character (before trailing punctuation)
    end_idx = len(display_word)
    while end_idx > 0 and not display_word[end_idx - 1].isalpha():
        end_idx -= 1
    if end_idx == 0:
        return (0, len(display_word))

    start_word = end_idx
    while start_word > 0 and display_word[start_word - 1].isalpha():
        start_word -= 1

    alpha_tail = display_word[start_word:end_idx].lower()

    # Special grammatical suffix spans matching prompt examples ("work**ed**", "ask**s**")
    if suffix_type == "ed" and alpha_tail.endswith("ed") and len(alpha_tail) > 2:
        return (end_idx - 2, end_idx)
    if suffix_type == "s":
        if suffix_ipa == "/ɪz/" and alpha_tail.endswith("es") and len(alpha_tail) > 2:
            return (end_idx - 2, end_idx)
        if alpha_tail.endswith("s") and len(alpha_tail) > 1:
            return (end_idx - 1, end_idx)

    # Match phoneme-specific orthographic ending patterns
    for pat in _TAIL_PATTERNS.get(final_phone, ()):
        if alpha_tail.endswith(pat) and len(alpha_tail) >= len(pat):
            # Avoid highlighting the entire word if it's longer than 1 char and a shorter match exists
            if len(pat) < len(alpha_tail) or len(alpha_tail) <= 2:
                return (end_idx - len(pat), end_idx)

    return (max(start_word, end_idx - 1), end_idx)


def extract_final_consonant(
    display_word: str,
    phones: tuple[str, ...] | list[str],
) -> FinalConsonantInfo | None:
    """
    Extract target final consonant, consonant cluster, -s/-ed suffix pronunciation,
    orthographic letter span, and Vietnamese articulation tip from ARPAbet phones.
    """
    if not phones:
        return None

    # Gather all trailing consonants after the last vowel
    coda: list[str] = []
    for p in reversed(phones):
        if _is_vowel(p):
            break
        coda.append(_strip_stress(p))
    coda.reverse()

    if not coda:
        return None

    final_phone = coda[-1]
    meta = _FINAL_CONSONANT_META.get(final_phone)
    if meta is None:
        return None

    category, is_plosive, tip_vi = meta
    final_ipa = f"/{_CONSONANT_IPA[final_phone]}/"

    # Detect consonant clusters (2+ trailing consonants where final is a target consonant;
    # ignore post-vocalic R+C like 'hard' unless there are 2+ non-R consonants like 'worlds' /ldz/)
    non_r_coda = [c for c in coda if c != "R"]
    is_cluster = len(non_r_coda) >= 2
    cluster_ipa = (
        "/" + "".join(_CONSONANT_IPA.get(c, c.lower()) for c in non_r_coda) + "/"
        if is_cluster
        else None
    )

    # Check clean alphabetic core for -ed and -s/-es grammatical suffix detection
    m = _RE_ALPHA_WORD.search(display_word)
    alpha_lower = m.group(0).lower() if m else ""
    # Skip words with apostrophe for -s suffix unless plain plural/verb
    suffix_type = None
    suffix_ipa = None

    if (
        "'" not in alpha_lower
        and len(alpha_lower) >= 4
        and alpha_lower.endswith("ed")
        and alpha_lower not in _NON_ED_SUFFIX_WORDS
    ):
        if final_phone == "T":
            suffix_type, suffix_ipa = "ed", "/t/"
        elif final_phone == "D":
            prev_phone = phones[-2] if len(phones) >= 2 else ""
            if _strip_stress(prev_phone) in {"IH", "AH"} and prev_phone.endswith("0"):
                suffix_type, suffix_ipa = "ed", "/ɪd/"
            else:
                suffix_type, suffix_ipa = "ed", "/d/"
    elif (
        "'" not in alpha_lower
        and len(alpha_lower) >= 3
        and alpha_lower.endswith("s")
        and not alpha_lower.endswith("ss")
        and alpha_lower not in _NON_S_SUFFIX_WORDS
    ):
        if final_phone == "S":
            suffix_type, suffix_ipa = "s", "/s/"
        elif final_phone == "Z":
            prev_phone = phones[-2] if len(phones) >= 2 else ""
            if _strip_stress(prev_phone) in {"IH", "AH"} and prev_phone.endswith("0") and alpha_lower.endswith("es"):
                suffix_type, suffix_ipa = "s", "/ɪz/"
            else:
                suffix_type, suffix_ipa = "s", "/z/"

    letters_start, letters_end = _locate_ending_letters(
        display_word=display_word,
        final_phone=final_phone,
        suffix_type=suffix_type,
        suffix_ipa=suffix_ipa,
    )

    # Enrich tip when word has a special suffix or consonant cluster
    full_tip = tip_vi
    if suffix_type == "ed" and suffix_ipa:
        full_tip = f"Đuôi -ed đọc là {suffix_ipa}. {tip_vi}"
    elif suffix_type == "s" and suffix_ipa:
        full_tip = f"Đuôi -s/-es đọc là {suffix_ipa}. {tip_vi}"
    elif is_cluster and cluster_ipa:
        full_tip = f"Cụm phụ âm cuối {cluster_ipa}: phát âm lần lượt từng phụ âm, không bỏ âm cuối. {tip_vi}"

    return FinalConsonantInfo(
        ipa=final_ipa,
        cluster_ipa=cluster_ipa,
        category=category,
        letters_start=letters_start,
        letters_end=letters_end,
        suffix_type=suffix_type,
        suffix_ipa=suffix_ipa,
        is_cluster=is_cluster,
        is_plosive=is_plosive,
        tip_vi=full_tip,
    )


def analyze_word_phonetics(
    display_word: str,
    normalized_text: str | None = None,
) -> tuple[str, tuple[int, int] | None, FinalConsonantInfo | None]:
    """
    Analyze a single WordToken (which may expand to multiple normalized words like '$5' -> 'five dollars').
    Returns (formatted_ipa_with_slashes, stressed_orthographic_span, final_consonant_info).
    """
    source = normalized_text or display_word
    norm_tokens = _RE_ALPHA_WORD.findall(source)
    if not norm_tokens:
        return "", None, None

    ipa_parts: list[str] = []
    last_phones: tuple[str, ...] = ()
    primary_syl = -1
    total_syl = 0

    for idx, tok in enumerate(norm_tokens):
        if len(norm_tokens) > 1 and len(tok) == 1 and tok.isupper() and tok in _LETTER_NAME_ARPABET:
            phones = _LETTER_NAME_ARPABET[tok]
        else:
            phones = lookup_arpabet(tok)
        if not phones:
            continue
        ipa_str, p_syl, t_syl = arpabet_to_ipa(phones)
        if ipa_str:
            ipa_parts.append(ipa_str)
        if idx == 0:
            primary_syl, total_syl = p_syl, t_syl
        last_phones = phones

    if not ipa_parts:
        return "", None, None

    full_ipa = "/" + " ".join(ipa_parts) + "/"

    # Only compute orthographic stress span and final consonant letters when display is an English word
    is_single_alpha = len(norm_tokens) == 1 and bool(_RE_ALPHA_WORD.search(display_word))
    stressed_span = (
        find_stressed_orthographic_span(display_word, primary_syl, total_syl)
        if is_single_alpha
        else None
    )
    final_cons = (
        extract_final_consonant(display_word, last_phones)
        if is_single_alpha and last_phones
        else None
    )

    return full_ipa, stressed_span, final_cons


def enrich_words_with_phonetics(words: list[WordToken]) -> list[FinalConsonantSummaryItem]:
    """Populate IPA, stressed syllable spans, and final consonant info on each WordToken in place."""
    for w in words:
        ipa, stressed_span, final_cons = analyze_word_phonetics(w.display, w.normalized)
        w.ipa = ipa or None
        w.stressed_span = stressed_span
        w.final_consonant = final_cons

    return build_final_consonant_summary(words)


def build_final_consonant_summary(words: list[WordToken]) -> list[FinalConsonantSummaryItem]:
    """Aggregate unique words with notable final consonants for the end-of-passage drill list."""
    grouped: dict[str, FinalConsonantSummaryItem] = {}

    for w in words:
        fc = w.final_consonant
        if not fc or not w.ipa:
            continue
        m = _RE_ALPHA_WORD.search(w.display)
        if not m:
            continue
        clean_word = m.group(0)
        key = clean_word.lower()

        # Skip tiny function words (in, on, at, it, an, of, and, is) unless they have clusters/suffixes
        if not w.is_content_word and not fc.is_cluster and fc.suffix_type is None and len(key) <= 3:
            continue

        if key in grouped:
            grouped[key].occurrences += 1
            grouped[key].word_indices.append(w.index)
        else:
            grouped[key] = FinalConsonantSummaryItem(
                word=clean_word,
                ipa=w.ipa,
                final_consonant=fc,
                occurrences=1,
                word_indices=[w.index],
            )

    def _priority(item: FinalConsonantSummaryItem) -> tuple[int, int, str]:
        fc = item.final_consonant
        # Prioritize clusters, -ed/-s endings, plosives, sibilants/fricatives, then nasals/lateral
        score = 0
        if fc.is_cluster:
            score += 4
        if fc.suffix_type in ("ed", "s"):
            score += 3
        if fc.category == "plosive":
            score += 2
        elif fc.category in ("sibilant", "fricative"):
            score += 1
        return (-score, -item.occurrences, item.word.lower())

    return sorted(grouped.values(), key=_priority)


def _levenshtein_seq(a: Sequence[str], b: Sequence[str]) -> int:
    if a == b:
        return 0
    la, lb = len(a), len(b)
    if la == 0:
        return lb
    if lb == 0:
        return la
    prev = list(range(lb + 1))
    for i in range(1, la + 1):
        curr = [i] + [0] * lb
        ai = a[i - 1]
        for j in range(1, lb + 1):
            cost = 0 if ai == b[j - 1] else 1
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
        prev = curr
    return prev[lb]


def _extract_coda_phones(phones: tuple[str, ...] | list[str]) -> list[str]:
    coda: list[str] = []
    for p in reversed(phones):
        if _is_vowel(p):
            break
        coda.append(_strip_stress(p))
    coda.reverse()
    return coda


_VOICING_PAIRS: dict[str, str] = {
    "S": "Z", "Z": "S",
    "T": "D", "D": "T",
    "P": "B", "B": "P",
    "K": "G", "G": "K",
    "F": "V", "V": "F",
    "TH": "DH", "DH": "TH",
    "CH": "JH", "JH": "CH",
}


def _word_arpabet_for_scoring(text: str) -> tuple[str, ...]:
    tokens = _RE_ALPHA_WORD.findall(text)
    if not tokens:
        return ()
    combined: list[str] = []
    for tok in tokens:
        if len(tokens) > 1 and len(tok) == 1 and tok.isupper() and tok in _LETTER_NAME_ARPABET:
            combined.extend(_LETTER_NAME_ARPABET[tok])
        else:
            combined.extend(lookup_arpabet(tok))
    return tuple(combined)


def score_single_word_pronunciation(
    target_word: str,
    spoken_candidates: list[str],
) -> dict[str, Any]:
    """
    Score a learner's spoken pronunciation of a single target English word against
    SpeechRecognition top-N candidates using ARPAbet phoneme similarity and
    Vietnamese-specific final-consonant / cluster / vowel diagnostics.
    """
    from app.services.normalizer import normalize_text

    clean_target = target_word.strip()
    norm_target = normalize_text(clean_target).normalized_text if clean_target else ""
    target_ipa, _, target_fc = analyze_word_phonetics(clean_target, norm_target)
    target_phones = _word_arpabet_for_scoring(norm_target or clean_target)
    target_stripped = [_strip_stress(p) for p in target_phones]
    target_alpha = re.sub(r"[^a-z0-9']", "", (norm_target or clean_target).lower())

    # Collect deduplicated candidate strings (both full phrase and individual words)
    expanded: list[str] = []
    seen_cand: set[str] = set()
    for raw in spoken_candidates:
        c = raw.strip()
        if not c:
            continue
        low = c.lower()
        if low not in seen_cand:
            seen_cand.add(low)
            expanded.append(c)
        # If target is 1 word but browser heard multiple words, also test each token
        if " " in c and " " not in (norm_target or clean_target).strip():
            for piece in c.split():
                p_clean = re.sub(r"^[^A-Za-z0-9']+|[^A-Za-z0-9']+$", "", piece)
                if p_clean and p_clean.lower() not in seen_cand:
                    seen_cand.add(p_clean.lower())
                    expanded.append(p_clean)

    if not expanded:
        return {
            "target_word": clean_target,
            "target_ipa": target_ipa,
            "best_spoken": "",
            "spoken_ipa": "",
            "score": 0,
            "passed": False,
            "verdict_vi": "Chưa nhận diện được giọng đọc — hãy nói to, rõ sát micro rồi thử lại.",
            "issues_vi": ["Không nghe rõ từ vừa đọc. Hãy nghe lại giọng mẫu (1.0x hoặc chậm 0.65x) rồi thử lại."],
            "tip_vi": target_fc.tip_vi if target_fc else None,
            "final_consonant": target_fc,
        }

    best_score = -1
    best_spoken = expanded[0]
    best_spoken_phones: tuple[str, ...] = ()
    best_spoken_ipa = ""
    exact_match = False

    for cand in expanded:
        cand_norm = normalize_text(cand).normalized_text if cand else cand
        cand_alpha = re.sub(r"[^a-z0-9']", "", (cand_norm or cand).lower())
        cand_phones = _word_arpabet_for_scoring(cand_norm or cand)
        cand_stripped = [_strip_stress(p) for p in cand_phones]
        cand_ipa, _, _ = analyze_word_phonetics(cand, cand_norm)

        # Exact orthographic match or exact ARPAbet homophone (e.g. two/to, sun/son)
        if (target_alpha and cand_alpha == target_alpha) or (
            target_stripped and cand_stripped == target_stripped
        ):
            best_score = 100
            best_spoken = cand
            best_spoken_phones = cand_phones
            best_spoken_ipa = cand_ipa or target_ipa
            exact_match = True
            break

        # Phoneme similarity (primary weight: 75%) + orthographic similarity (25%)
        if target_stripped and cand_stripped:
            p_dist = _levenshtein_seq(target_stripped, cand_stripped)
            p_sim = max(0.0, 1.0 - p_dist / max(len(target_stripped), len(cand_stripped)))
        else:
            p_sim = 0.0

        if target_alpha and cand_alpha:
            c_dist = _levenshtein_seq(list(target_alpha), list(cand_alpha))
            c_sim = max(0.0, 1.0 - c_dist / max(len(target_alpha), len(cand_alpha)))
        else:
            c_sim = 0.0

        combined_score = round((p_sim * 0.75 + c_sim * 0.25) * 100)
        if combined_score > best_score:
            best_score = combined_score
            best_spoken = cand
            best_spoken_phones = cand_phones
            best_spoken_ipa = cand_ipa

    issues: list[str] = []
    if not exact_match:
        target_coda = _extract_coda_phones(target_phones)
        spoken_coda = _extract_coda_phones(best_spoken_phones)
        spoken_stripped = [_strip_stress(p) for p in best_spoken_phones]

        # 1. Missing final consonant / dropped ending (e.g. worked -> work, asks -> ask, build -> bill)
        if target_fc and target_coda:
            target_final = target_coda[-1]
            spoken_final = spoken_coda[-1] if spoken_coda else None

            if (
                len(spoken_stripped) < len(target_stripped)
                and target_stripped[: len(spoken_stripped)] == spoken_stripped
            ):
                missing_phones = target_stripped[len(spoken_stripped) :]
                missing_ipa = "/" + "".join(_CONSONANT_IPA.get(p, p.lower()) for p in missing_phones) + "/"
                if target_fc.suffix_type and target_fc.suffix_ipa:
                    issues.append(
                        f'Bạn đang thiếu đuôi -{target_fc.suffix_type} ({target_fc.suffix_ipa}) — máy nghe giống "{best_spoken}" {best_spoken_ipa} thay vì "{clean_target}" {target_ipa}.'
                    )
                else:
                    issues.append(
                        f'Bạn đang nuốt âm cuối {missing_ipa} — máy nghe giống "{best_spoken}" {best_spoken_ipa} thay vì "{clean_target}" {target_ipa}.'
                    )
                best_score = min(best_score, 74)
            elif target_fc.is_cluster and len(spoken_coda) < len(target_coda):
                issues.append(
                    f'Cụm phụ âm cuối {target_fc.cluster_ipa} chưa đủ âm — hãy bật nối tiếp từng phụ âm thay vì chỉ đọc "{best_spoken}".'
                )
                best_score = min(best_score, 76)
            elif spoken_final and spoken_final != target_final:
                spoken_final_ipa = f"/{_CONSONANT_IPA.get(spoken_final, spoken_final.lower())}/"
                if _VOICING_PAIRS.get(target_final) == spoken_final:
                    issues.append(
                        f'Nhầm âm cuối vô thanh/hữu thanh: cần bật {target_fc.ipa} thay vì {spoken_final_ipa} (máy nghe thành "{best_spoken}").'
                    )
                else:
                    issues.append(
                        f'Âm cuối chưa khớp: mục tiêu là {target_fc.ipa} nhưng máy nghe ra {spoken_final_ipa} ("{best_spoken}").'
                    )
                best_score = min(best_score, 78)

        # 2. Vowel mismatch diagnostic
        t_vowels = [_strip_stress(p) for p in target_phones if _is_vowel(p)]
        s_vowels = [_strip_stress(p) for p in best_spoken_phones if _is_vowel(p)]
        if t_vowels and s_vowels and t_vowels[0] != s_vowels[0]:
            tv_ipa = _VOWEL_IPA.get(t_vowels[0], t_vowels[0].lower())
            sv_ipa = _VOWEL_IPA.get(s_vowels[0], s_vowels[0].lower())
            issues.append(
                f'Nguyên âm chính hơi lệch: mục tiêu là /{tv_ipa}/ nhưng bạn đọc gần với /{sv_ipa}/ ("{best_spoken}").'
            )

        if not issues:
            issues.append(
                f'Máy nhận diện nghe giống "{best_spoken}" {best_spoken_ipa}. Hãy bấm "Nghe chậm 0.65x" để chú ý từng âm tiết rồi đọc lại.'
            )

    score = max(0, min(100, int(best_score)))
    passed = score >= 85
    if score == 100:
        verdict = "Chuẩn xác tuyệt đối! Phát âm rất rõ ràng."
    elif passed:
        verdict = "Rất tốt! Phát âm đạt chuẩn."
    elif score >= 65:
        verdict = "Gần đúng — hãy chỉnh nhẹ lỗi bên dưới rồi đọc lại nhé!"
    else:
        verdict = "Chưa khớp — nghe mẫu chậm (0.65x) rồi thử lại nhé!"

    return {
        "target_word": clean_target,
        "target_ipa": target_ipa,
        "best_spoken": best_spoken,
        "spoken_ipa": best_spoken_ipa,
        "score": score,
        "passed": passed,
        "verdict_vi": verdict,
        "issues_vi": issues,
        "tip_vi": target_fc.tip_vi if target_fc else None,
        "final_consonant": target_fc,
    }
