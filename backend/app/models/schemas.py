from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.config import MAX_RATE, MAX_TEXT_LENGTH, MIN_RATE

FinalConsonantCategory = Literal["plosive", "sibilant", "fricative", "nasal_lateral"]
FinalConsonantMode = Literal["off", "light", "medium", "strong"]


class VoiceInfo(BaseModel):
    id: str
    name: str
    locale: str
    accent: Literal["US", "UK"]
    gender: Literal["female", "male"]
    description_vi: str
    preview_url: str
    tag_vi: str | None = None


class TokenSpan(BaseModel):
    index: int
    display: str
    normalized: str
    norm_words: list[str]
    changed: bool
    sentence_index: int
    paragraph_break_after: bool = False


class NormalizeRequest(BaseModel):
    text: str = Field(..., min_length=1)

    @field_validator("text")
    @classmethod
    def validate_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Vui lòng nhập đoạn văn tiếng Anh trước khi tiếp tục.")
        if len(cleaned) > MAX_TEXT_LENGTH:
            raise ValueError(
                f"Đoạn văn quá dài ({len(cleaned)}/{MAX_TEXT_LENGTH} ký tự). Vui lòng rút ngắn tối đa {MAX_TEXT_LENGTH} ký tự."
            )
        return cleaned


class NormalizeResponse(BaseModel):
    original_text: str
    normalized_text: str
    spans: list[TokenSpan]
    changed_count: int
    word_count: int
    char_count: int


class FinalConsonantInfo(BaseModel):
    ipa: str
    cluster_ipa: str | None = None
    category: FinalConsonantCategory
    letters_start: int
    letters_end: int
    suffix_type: Literal["s", "ed"] | None = None
    suffix_ipa: str | None = None
    is_cluster: bool = False
    is_plosive: bool = False
    tip_vi: str


class FinalConsonantSummaryItem(BaseModel):
    word: str
    ipa: str
    final_consonant: FinalConsonantInfo
    occurrences: int
    word_indices: list[int]


class WordToken(BaseModel):
    index: int
    display: str
    normalized: str
    start_ms: int
    end_ms: int
    sentence_index: int
    chunk_index: int = 0
    paragraph_break_after: bool = False
    ipa: str | None = None
    stressed_span: tuple[int, int] | None = None
    is_content_word: bool = True
    pos: str = ""
    final_consonant: FinalConsonantInfo | None = None


class SentenceInfo(BaseModel):
    index: int
    text: str
    start_word_idx: int
    end_word_idx: int
    start_ms: int
    end_ms: int


class ChunkInfo(BaseModel):
    index: int
    sentence_index: int
    text: str
    start_word_idx: int
    end_word_idx: int
    start_ms: int
    end_ms: int


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1)
    normalized_text: str | None = None
    voice: str = "en-US-AvaNeural"
    rate: float = Field(default=1.0, ge=MIN_RATE, le=MAX_RATE)
    provider: str = "edge"
    final_consonant_mode: FinalConsonantMode = "off"
    enhance_stress: bool = False
    chunk_mode: bool = False
    chunk_pause_ms: int = Field(default=450, ge=200, le=1000)
    custom_chunk_breaks: list[int] | None = None

    @field_validator("text")
    @classmethod
    def validate_text(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Vui lòng nhập đoạn văn tiếng Anh.")
        if len(cleaned) > MAX_TEXT_LENGTH:
            raise ValueError(
                f"Đoạn văn vượt quá giới hạn {MAX_TEXT_LENGTH} ký tự ({len(cleaned)} ký tự)."
            )
        return cleaned

    @field_validator("normalized_text")
    @classmethod
    def validate_norm_text(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        if len(cleaned) > MAX_TEXT_LENGTH * 2:
            raise ValueError("Văn bản sau chuẩn hoá quá dài.")
        return cleaned


class SynthesizeResponse(BaseModel):
    audio_url: str
    audio_key: str
    duration_ms: int
    cache_hit: bool
    provider: str
    aligned_by: Literal["word_boundary", "forced_alignment", "interpolated"]
    voice: str
    rate: float
    final_consonant_mode: FinalConsonantMode = "off"
    enhance_stress: bool = False
    chunk_mode: bool = False
    chunk_pause_ms: int = 450
    original_text: str
    normalized_text: str
    words: list[WordToken]
    sentences: list[SentenceInfo]
    chunks: list[ChunkInfo] = Field(default_factory=list)
    final_consonant_summary: list[FinalConsonantSummaryItem] = Field(default_factory=list)


class SynthesizeWordRequest(BaseModel):
    word: str = Field(..., min_length=1, max_length=80)
    voice: str = "en-US-AvaNeural"
    rate: float = Field(default=1.0, ge=MIN_RATE, le=MAX_RATE)
    provider: str = "edge"


class SynthesizeWordResponse(BaseModel):
    word: str
    audio_url: str
    rate: float = 1.0
    ipa: str
    stressed_span: tuple[int, int] | None = None
    final_consonant: FinalConsonantInfo | None = None
    tip_vi: str | None = None


class ScoreWordRequest(BaseModel):
    target_word: str = Field(..., min_length=1, max_length=80)
    spoken_candidates: list[str] = Field(default_factory=list, max_length=10)


class ScoreWordResponse(BaseModel):
    target_word: str
    target_ipa: str
    best_spoken: str
    spoken_ipa: str
    score: int = Field(..., ge=0, le=100)
    passed: bool
    verdict_vi: str
    issues_vi: list[str] = Field(default_factory=list)
    tip_vi: str | None = None
    final_consonant: FinalConsonantInfo | None = None


class TranslateRequest(BaseModel):
    sentences: list[str] = Field(..., min_length=1, max_length=200)


class TranslateResponse(BaseModel):
    translations: list[str]
