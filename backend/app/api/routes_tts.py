from __future__ import annotations

import asyncio
import hashlib
import json
import re

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import FileResponse

from app.config import AUDIO_DIR, PREVIEW_DIR, WORD_AUDIO_DIR
from app.db import get_cached_synthesis, save_cached_synthesis
from app.models.schemas import (
    FinalConsonantMode,
    NormalizeRequest,
    NormalizeResponse,
    ScoreWordRequest,
    ScoreWordResponse,
    SentenceInfo,
    SynthesizeRequest,
    SynthesizeResponse,
    SynthesizeWordRequest,
    SynthesizeWordResponse,
    TokenSpan,
    TranslateRequest,
    TranslateResponse,
    VoiceInfo,
    WordToken,
)
from app.services.audio_utils import (
    SAMPLE_RATE,
    apply_stress_prosody_pcm,
    decode_to_pcm,
    encode_pcm_to_mp3,
    insert_micro_pauses_pcm,
)
from app.services.chunker import assign_chunks_to_words, normalize_custom_chunk_breaks
from app.services.nlp_analyzer import tag_sentence_stress
from app.services.normalizer import normalize_text, reconcile_edited_normalization
from app.services.phonetics import (
    analyze_word_phonetics,
    enrich_words_with_phonetics,
    score_single_word_pronunciation,
)
from app.services.translator import TranslationError, translate_sentences_en_to_vi
from app.services.tts_base import (
    RawSynthesisResult,
    TTSError,
    TTSNetworkError,
    TTSVoiceError,
    align_boundaries_to_spans,
)
from app.services.tts_edge import EdgeTTSProvider
from app.services.tts_providers_ext import get_tts_provider

router = APIRouter(prefix="/api", tags=["tts"])

_CONSONANT_START_RE = re.compile(r"^[bcdfghjklmnpqrstvwxyz]", re.IGNORECASE)


def _compute_cache_key(payload: dict) -> str:
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:32]


def _effective_rate_for_fc(base_rate: float, mode: FinalConsonantMode) -> float:
    factors = {"off": 1.0, "light": 0.96, "medium": 0.92, "strong": 0.85}
    return max(0.5, round(base_rate * factors[mode], 2))


def _build_chunk_segments(
    spans: list[TokenSpan],
    chunk_starts: list[int],
    seg_rate: float,
    chunk_pause_ms: int,
) -> list[tuple[str, float, int]]:
    """Build per-chunk synthesis segments with exact trailing pause duration."""
    segments: list[tuple[str, float, int]] = []
    for idx, s_i in enumerate(chunk_starts):
        e_i = chunk_starts[idx + 1] if idx + 1 < len(chunk_starts) else len(spans)
        group = spans[s_i:e_i]
        if not group:
            continue
        seg_text = " ".join(sp.normalized for sp in group)
        is_last = idx == len(chunk_starts) - 1
        pause = 0 if is_last else chunk_pause_ms
        segments.append((seg_text, seg_rate, pause))
    return segments


def _build_final_consonant_segments(
    spans: list[TokenSpan],
    base_rate: float,
    mode: FinalConsonantMode,
) -> tuple[list[tuple[str, float, int]], set[int]]:
    """
    Build synthesis segments for 'Đọc rõ âm cuối' (medium / strong):
    Splitting at plosive-ending content words forces neural TTS to audibly release
    the final stop (/t, d, k, p, b, g/) instead of co-articulating or dropping it.
    """
    if mode not in ("medium", "strong"):
        return [], set()

    seg_rate = _effective_rate_for_fc(base_rate, mode)
    pause_ms = 85 if mode == "medium" else 120
    max_splits = 14 if mode == "medium" else 20

    candidate_breaks: list[tuple[int, int]] = []
    for i, sp in enumerate(spans[:-1]):
        if sp.sentence_index != spans[i + 1].sentence_index:
            continue
        _, _, fc = analyze_word_phonetics(sp.display, sp.normalized)
        if not fc:
            continue
        next_clean = re.sub(r"^[^A-Za-z]+", "", spans[i + 1].display)
        next_is_consonant = bool(_CONSONANT_START_RE.match(next_clean))

        if fc.is_plosive and (fc.is_cluster or fc.suffix_type == "ed"):
            priority = 3 if next_is_consonant else 2
            candidate_breaks.append((priority, i))
        elif fc.is_plosive and next_is_consonant and len(sp.display) >= 3:
            candidate_breaks.append((2, i))
        elif mode == "strong" and (fc.is_plosive or fc.is_cluster) and len(sp.display) >= 4:
            candidate_breaks.append((1, i))

    candidate_breaks.sort(key=lambda x: (-x[0], x[1]))
    chosen_breaks: list[int] = []
    for _, idx in candidate_breaks:
        if len(chosen_breaks) >= max_splits:
            break
        if all(abs(idx - existing) >= 2 for existing in chosen_breaks):
            chosen_breaks.append(idx)

    split_set = set(chosen_breaks)
    if not split_set:
        return [], set()

    segments: list[tuple[str, float, int]] = []
    buf: list[str] = []
    for i, sp in enumerate(spans):
        buf.append(sp.normalized)
        is_last = i == len(spans) - 1
        next_new_sent = not is_last and spans[i + 1].sentence_index != sp.sentence_index
        if i in split_set:
            segments.append((" ".join(buf), seg_rate, pause_ms))
            buf = []
        elif next_new_sent or is_last:
            segments.append((" ".join(buf), seg_rate, 0))
            buf = []
    if buf:
        segments.append((" ".join(buf), seg_rate, 0))

    return segments, split_set


def _shift_words_for_inserted_pauses(
    words: list[WordToken],
    sentences: list[SentenceInfo],
    applied_pauses: list[tuple[int, int]],
) -> None:
    if not applied_pauses:
        return
    for w in words:
        shift_start = sum(p_ms for cut_ms, p_ms in applied_pauses if cut_ms <= w.start_ms)
        shift_end = sum(p_ms for cut_ms, p_ms in applied_pauses if cut_ms < w.end_ms)
        w.start_ms += shift_start
        w.end_ms += shift_end

    by_sent: dict[int, list[WordToken]] = {}
    for w in words:
        by_sent.setdefault(w.sentence_index, []).append(w)
    for s in sentences:
        grp = by_sent.get(s.index)
        if grp:
            s.start_ms = grp[0].start_ms
            s.end_ms = grp[-1].end_ms


async def run_synthesis_pipeline(req: SynthesizeRequest) -> SynthesizeResponse:
    """Core reusable synthesis pipeline (used by /api/synthesize and video exporter)."""
    tts = get_tts_provider(req.provider)
    tts.validate_voice(req.voice)

    norm_result = (
        reconcile_edited_normalization(req.text, req.normalized_text)
        if req.normalized_text
        else normalize_text(req.text)
    )

    chunk_starts = normalize_custom_chunk_breaks(norm_result.spans, req.custom_chunk_breaks)

    cache_key = _compute_cache_key(
        {
            "v": 3,
            "provider": req.provider,
            "voice": req.voice,
            "rate": round(req.rate, 2),
            "final_consonant_mode": req.final_consonant_mode,
            "enhance_stress": req.enhance_stress,
            "chunk_mode": req.chunk_mode,
            "chunk_pause_ms": req.chunk_pause_ms if req.chunk_mode else 0,
            "chunk_starts": chunk_starts,
            "original_text": norm_result.original_text,
            "normalized_text": norm_result.normalized_text,
        }
    )

    cached = get_cached_synthesis(cache_key)
    if cached:
        audio_path = AUDIO_DIR / cached["audio_filename"]
        if audio_path.exists() and audio_path.stat().st_size > 0:
            data = cached["payload"]
            data["cache_hit"] = True
            return SynthesizeResponse(**data)

    audio_filename = f"{cache_key}.mp3"
    audio_path = AUDIO_DIR / audio_filename

    effective_rate = _effective_rate_for_fc(req.rate, req.final_consonant_mode)
    already_split_indices: set[int] = set()

    if req.chunk_mode and isinstance(tts, EdgeTTSProvider):
        segments = _build_chunk_segments(
            norm_result.spans,
            chunk_starts=chunk_starts,
            seg_rate=effective_rate,
            chunk_pause_ms=req.chunk_pause_ms,
        )
        # Chunk end indices already have natural pause boundaries
        for idx, s_i in enumerate(chunk_starts):
            e_i = (chunk_starts[idx + 1] - 1) if idx + 1 < len(chunk_starts) else (len(norm_result.spans) - 1)
            already_split_indices.add(e_i)
        raw: RawSynthesisResult = await tts.synthesize_segments(
            segments=segments,
            voice=req.voice,
            output_path=audio_path,
        )
    else:
        fc_segments, already_split_indices = (
            _build_final_consonant_segments(norm_result.spans, req.rate, req.final_consonant_mode)
            if isinstance(tts, EdgeTTSProvider)
            else ([], set())
        )
        if fc_segments and isinstance(tts, EdgeTTSProvider):
            raw = await tts.synthesize_segments(
                segments=fc_segments,
                voice=req.voice,
                output_path=audio_path,
            )
        else:
            raw = await tts.synthesize(
                text=norm_result.normalized_text,
                voice=req.voice,
                rate=effective_rate,
                output_path=audio_path,
            )

    words, sentences = align_boundaries_to_spans(
        spans=norm_result.spans,
        boundaries=raw.boundaries,
        total_duration_ms=raw.duration_ms,
    )

    tag_sentence_stress(words)
    summary = enrich_words_with_phonetics(words)

    duration_ms = raw.duration_ms
    needs_micro_pauses = (
        req.final_consonant_mode == "light"
        or (req.chunk_mode and req.final_consonant_mode in ("medium", "strong"))
    )
    needs_stress_dsp = req.enhance_stress and not tts.supports_ssml

    if needs_micro_pauses or needs_stress_dsp:
        pcm = await asyncio.to_thread(decode_to_pcm, audio_path, SAMPLE_RATE)

        if needs_micro_pauses:
            micro_ms = {"light": 55, "medium": 80, "strong": 110}.get(req.final_consonant_mode, 55)
            cut_times = [
                w.end_ms
                for w in words[:-1]
                if w.final_consonant
                and w.final_consonant.is_plosive
                and w.is_content_word
                and w.index not in already_split_indices
                and words[w.index + 1].sentence_index == w.sentence_index
            ]
            pcm, applied = await asyncio.to_thread(
                insert_micro_pauses_pcm, pcm, cut_times, micro_ms, SAMPLE_RATE
            )
            _shift_words_for_inserted_pauses(words, sentences, applied)

        if needs_stress_dsp:
            intervals = [(w.start_ms, w.end_ms, w.is_content_word) for w in words]
            pcm = await asyncio.to_thread(apply_stress_prosody_pcm, pcm, intervals, SAMPLE_RATE)

        duration_ms = await asyncio.to_thread(encode_pcm_to_mp3, pcm, audio_path, SAMPLE_RATE)

    chunks = assign_chunks_to_words(words, chunk_starts)

    response = SynthesizeResponse(
        audio_url=f"/api/media/{audio_filename}",
        audio_key=cache_key,
        duration_ms=duration_ms,
        cache_hit=False,
        provider=tts.name,
        aligned_by=raw.aligned_by,  # type: ignore[arg-type]
        voice=req.voice,
        rate=round(req.rate, 2),
        final_consonant_mode=req.final_consonant_mode,
        enhance_stress=req.enhance_stress,
        chunk_mode=req.chunk_mode,
        chunk_pause_ms=req.chunk_pause_ms,
        original_text=norm_result.original_text,
        normalized_text=norm_result.normalized_text,
        words=words,
        sentences=sentences,
        chunks=chunks,
        final_consonant_summary=summary,
    )

    save_cached_synthesis(
        cache_key=cache_key,
        audio_filename=audio_filename,
        duration_ms=duration_ms,
        payload=response.model_dump(),
    )
    return response


@router.get("/voices", response_model=list[VoiceInfo])
async def list_voices(response: Response, provider: str = "edge") -> list[VoiceInfo]:
    try:
        tts = get_tts_provider(provider)
        response.headers["Cache-Control"] = "public, max-age=86400"
        return tts.list_voices()
    except TTSVoiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/voices/{voice_id}/preview")
async def preview_voice(voice_id: str, provider: str = "edge") -> FileResponse:
    try:
        tts = get_tts_provider(provider)
        tts.validate_voice(voice_id)
    except TTSVoiceError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    safe_name = f"{provider}_{voice_id}.mp3"
    preview_path = PREVIEW_DIR / safe_name
    if not preview_path.exists() or preview_path.stat().st_size == 0:
        try:
            await tts.synthesize_preview(voice_id, preview_path)
        except TTSNetworkError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except TTSError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    return FileResponse(
        preview_path,
        media_type="audio/mpeg",
        filename=safe_name,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.post("/normalize", response_model=NormalizeResponse)
async def normalize_endpoint(req: NormalizeRequest) -> NormalizeResponse:
    return normalize_text(req.text)


@router.post("/synthesize", response_model=SynthesizeResponse)
async def synthesize_endpoint(req: SynthesizeRequest) -> SynthesizeResponse:
    try:
        return await run_synthesis_pipeline(req)
    except TTSNetworkError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except TTSVoiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TTSError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/synthesize-word", response_model=SynthesizeWordResponse)
async def synthesize_word_endpoint(req: SynthesizeWordRequest) -> SynthesizeWordResponse:
    clean_word = req.word.strip()
    if not clean_word:
        raise HTTPException(status_code=400, detail="Từ cần phát âm không được để trống.")

    try:
        tts = get_tts_provider(req.provider)
        tts.validate_voice(req.voice)
    except TTSVoiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    norm_word = normalize_text(clean_word).normalized_text
    ipa, stressed_span, fc = analyze_word_phonetics(clean_word, norm_word)
    target_rate = round(req.rate, 2)

    word_key = _compute_cache_key(
        {"word": norm_word.lower(), "voice": req.voice, "rate": target_rate, "provider": req.provider}
    )
    filename = f"w_{word_key}.mp3"
    out_path = WORD_AUDIO_DIR / filename

    if not out_path.exists() or out_path.stat().st_size == 0:
        try:
            await tts.synthesize(text=norm_word, voice=req.voice, rate=target_rate, output_path=out_path)
        except TTSNetworkError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except TTSError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    return SynthesizeWordResponse(
        word=clean_word,
        audio_url=f"/api/media/words/{filename}",
        rate=target_rate,
        ipa=ipa,
        stressed_span=stressed_span,
        final_consonant=fc,
        tip_vi=fc.tip_vi if fc else None,
    )


@router.post("/score-word", response_model=ScoreWordResponse)
async def score_word_endpoint(req: ScoreWordRequest) -> ScoreWordResponse:
    clean_target = req.target_word.strip()
    if not clean_target:
        raise HTTPException(status_code=400, detail="Từ mục tiêu không được để trống.")
    result = score_single_word_pronunciation(clean_target, req.spoken_candidates)
    return ScoreWordResponse(**result)


@router.post("/translate", response_model=TranslateResponse)
async def translate_endpoint(req: TranslateRequest) -> TranslateResponse:
    try:
        translations = await translate_sentences_en_to_vi(req.sentences)
        return TranslateResponse(translations=translations)
    except TranslationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.api_route("/media/{filename}", methods=["GET", "HEAD"])
async def serve_audio(filename: str) -> FileResponse:
    if "/" in filename or "\\" in filename or ".." in filename or not filename.endswith(".mp3"):
        raise HTTPException(status_code=400, detail="Tên tệp âm thanh không hợp lệ.")
    path = AUDIO_DIR / filename
    if not path.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy tệp âm thanh yêu cầu.")
    return FileResponse(
        path,
        media_type="audio/mpeg",
        filename=filename,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@router.api_route("/media/words/{filename}", methods=["GET", "HEAD"])
async def serve_word_audio(filename: str) -> FileResponse:
    if "/" in filename or "\\" in filename or ".." in filename or not filename.endswith(".mp3"):
        raise HTTPException(status_code=400, detail="Tên tệp âm thanh không hợp lệ.")
    path = WORD_AUDIO_DIR / filename
    if not path.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy tệp âm thanh từ vựng.")
    return FileResponse(
        path,
        media_type="audio/mpeg",
        filename=filename,
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )
