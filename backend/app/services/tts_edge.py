from __future__ import annotations

import asyncio
import logging
from pathlib import Path

import aiohttp
import edge_tts

from app.models.schemas import VoiceInfo
from app.services.audio_utils import (
    SAMPLE_RATE,
    decode_mp3_bytes_to_pcm,
    encode_pcm_to_mp3,
    make_silence_pcm,
    probe_audio_duration_ms,
)
from app.services.forced_aligner import ForcedAligner
from app.services.tts_base import (
    RawSynthesisResult,
    TTSError,
    TTSNetworkError,
    TTSProvider,
    WordBoundary,
    rate_float_to_percent,
)

logger = logging.getLogger(__name__)

CURATED_EDGE_VOICES: list[VoiceInfo] = [
    VoiceInfo(
        id="en-US-AvaNeural",
        name="Ava (Mỹ · Nữ trẻ)",
        locale="en-US",
        accent="US",
        gender="female",
        description_vi="Giọng nữ Mỹ trẻ trung, trong sáng, thân thiện và hiện đại (Khuyên dùng)",
        preview_url="/api/voices/en-US-AvaNeural/preview",
        tag_vi="Trẻ · Sáng",
    ),
    VoiceInfo(
        id="en-US-EmmaNeural",
        name="Emma (Mỹ · Nữ trong sáng)",
        locale="en-US",
        accent="US",
        gender="female",
        description_vi="Giọng nữ Mỹ tươi sáng, nhẹ nhàng, dễ nghe, rất hợp luyện shadowing",
        preview_url="/api/voices/en-US-EmmaNeural/preview",
        tag_vi="Trẻ · Sáng",
    ),
    VoiceInfo(
        id="en-US-AnaNeural",
        name="Ana (Mỹ · Nữ tươi tắn)",
        locale="en-US",
        accent="US",
        gender="female",
        description_vi="Giọng nữ rất trẻ, trong trẻo, tươi vui và giàu năng lượng",
        preview_url="/api/voices/en-US-AnaNeural/preview",
        tag_vi="Trẻ · Sáng",
    ),
    VoiceInfo(
        id="en-GB-LibbyNeural",
        name="Libby (Anh · Nữ tươi sáng)",
        locale="en-GB",
        accent="UK",
        gender="female",
        description_vi="Giọng nữ Anh-Anh trẻ trung, tươi tắn, phát âm rõ nét chuẩn mực",
        preview_url="/api/voices/en-GB-LibbyNeural/preview",
        tag_vi="Trẻ · Sáng",
    ),
    VoiceInfo(
        id="en-US-JennyNeural",
        name="Jenny (Mỹ · Nữ)",
        locale="en-US",
        accent="US",
        gender="female",
        description_vi="Giọng Mỹ tự nhiên, phát âm rõ ràng, rất hợp luyện shadowing hàng ngày",
        preview_url="/api/voices/en-US-JennyNeural/preview",
    ),
    VoiceInfo(
        id="en-US-AndrewNeural",
        name="Andrew (Mỹ · Nam)",
        locale="en-US",
        accent="US",
        gender="male",
        description_vi="Giọng Mỹ nam ấm áp, nhịp điệu tự nhiên kiểu podcast",
        preview_url="/api/voices/en-US-AndrewNeural/preview",
    ),
    VoiceInfo(
        id="en-US-AriaNeural",
        name="Aria (Mỹ · Nữ biểu cảm)",
        locale="en-US",
        accent="US",
        gender="female",
        description_vi="Giọng Mỹ nữ giàu ngữ điệu, phù hợp hội thoại và kể chuyện",
        preview_url="/api/voices/en-US-AriaNeural/preview",
    ),
    VoiceInfo(
        id="en-US-GuyNeural",
        name="Guy (Mỹ · Nam tin tức)",
        locale="en-US",
        accent="US",
        gender="male",
        description_vi="Giọng Mỹ nam mạch lạc, rõ âm cuối, kiểu thuyết trình",
        preview_url="/api/voices/en-US-GuyNeural/preview",
    ),
    VoiceInfo(
        id="en-GB-SoniaNeural",
        name="Sonia (Anh · Nữ)",
        locale="en-GB",
        accent="UK",
        gender="female",
        description_vi="Giọng Anh-Anh (RP) chuẩn mực, dịu nhẹ và rõ ràng",
        preview_url="/api/voices/en-GB-SoniaNeural/preview",
    ),
    VoiceInfo(
        id="en-GB-RyanNeural",
        name="Ryan (Anh · Nam)",
        locale="en-GB",
        accent="UK",
        gender="male",
        description_vi="Giọng Anh-Anh nam trầm ấm, nhấn trọng âm rõ nét",
        preview_url="/api/voices/en-GB-RyanNeural/preview",
    ),
]


class EdgeTTSProvider(TTSProvider):
    """
    Free neural TTS provider powered by Microsoft Edge Read Aloud (edge-tts).

    Notes:
    - Requests boundary='WordBoundary' explicitly (edge-tts v7 defaults to SentenceBoundary).
    - Edge endpoint does not support custom inline SSML (<break>/<phoneme>), so supports_ssml=False.
    - Segment pauses and final-consonant stop releases use bounded parallel segment synthesis +
      sample-exact PCM stitching so timestamps stay accurate to < 1ms.
    """

    name = "edge"
    supports_word_boundary = True
    supports_ssml = False

    def list_voices(self) -> list[VoiceInfo]:
        return list(CURATED_EDGE_VOICES)

    async def _stream_edge_mp3(
        self,
        text: str,
        voice: str,
        rate: float,
    ) -> tuple[bytes, list[WordBoundary]]:
        rate_str = rate_float_to_percent(rate)
        last_exc: Exception | None = None
        retry_delays = (0.8, 1.8)

        for attempt in range(len(retry_delays) + 1):
            boundaries: list[WordBoundary] = []
            audio_bytes = bytearray()
            try:
                communicate = edge_tts.Communicate(
                    text=text,
                    voice=voice,
                    rate=rate_str,
                    boundary="WordBoundary",
                )
                async with asyncio.timeout(60):
                    async for chunk in communicate.stream():
                        chunk_type = chunk.get("type")
                        if chunk_type == "audio":
                            audio_bytes.extend(chunk["data"])
                        elif chunk_type == "WordBoundary":
                            offset_ticks = int(chunk["offset"])
                            duration_ticks = int(chunk["duration"])
                            start_ms = round(offset_ticks / 10_000)
                            end_ms = round((offset_ticks + duration_ticks) / 10_000)
                            boundaries.append(
                                WordBoundary(
                                    word=str(chunk["text"]),
                                    start_ms=start_ms,
                                    end_ms=max(start_ms + 10, end_ms),
                                )
                            )
                if audio_bytes:
                    return bytes(audio_bytes), boundaries
                last_exc = TTSError("Dịch vụ TTS trả về file âm thanh rỗng. Vui lòng thử lại.")
            except (TimeoutError, aiohttp.ClientError, OSError) as exc:
                last_exc = TTSNetworkError(
                    "Không thể kết nối tới máy chủ giọng đọc (mất mạng hoặc quá thời gian chờ). Vui lòng thử lại."
                )
                last_exc.__cause__ = exc
            except edge_tts.exceptions.NoAudioReceived as exc:
                last_exc = TTSError(
                    "Không nhận được âm thanh từ dịch vụ TTS. Vui lòng kiểm tra văn bản tiếng Anh hoặc thử đổi giọng khác."
                )
                last_exc.__cause__ = exc
            except Exception as exc:
                raise TTSError(f"Lỗi tổng hợp giọng đọc: {exc}") from exc

            if attempt < len(retry_delays):
                logger.warning("Edge TTS attempt %d failed; retrying in %.1fs...", attempt + 1, retry_delays[attempt])
                await asyncio.sleep(retry_delays[attempt])

        assert last_exc is not None
        raise last_exc

    async def synthesize(
        self,
        text: str,
        voice: str,
        rate: float,
        output_path: Path,
    ) -> RawSynthesisResult:
        self.validate_voice(voice)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = output_path.with_suffix(".tmp.mp3")

        audio_bytes, boundaries = await self._stream_edge_mp3(text, voice, rate)
        tmp_path.write_bytes(audio_bytes)
        tmp_path.replace(output_path)

        duration_ms = probe_audio_duration_ms(output_path)
        aligned_by = "word_boundary"

        if not boundaries:
            logger.warning("Edge TTS returned 0 WordBoundary events; attempting faster-whisper fallback.")
            try:
                boundaries = await asyncio.to_thread(ForcedAligner().align, output_path, text)
                aligned_by = "forced_alignment" if boundaries else "interpolated"
            except Exception as exc:
                logger.warning("Forced alignment fallback unavailable: %s", exc)
                aligned_by = "interpolated"

        return RawSynthesisResult(
            audio_path=output_path,
            duration_ms=duration_ms,
            boundaries=boundaries,
            aligned_by=aligned_by,
        )

    async def synthesize_segments(
        self,
        segments: list[tuple[str, float, int]],
        voice: str,
        output_path: Path,
    ) -> RawSynthesisResult:
        """
        Synthesize multiple `(segment_text, segment_rate, trailing_pause_ms)` segments concurrently,
        decode each to exact 24kHz mono PCM, stitch with digital silence, and shift WordBoundary
        timestamps by exact cumulative PCM sample durations (zero drift).
        """
        self.validate_voice(voice)
        non_empty = [(t.strip(), r, p) for t, r, p in segments if t.strip()]
        if not non_empty:
            raise TTSError("Không có nội dung để tổng hợp giọng đọc.")
        if len(non_empty) == 1 and non_empty[0][2] == 0:
            return await self.synthesize(non_empty[0][0], voice, non_empty[0][1], output_path)

        sem = asyncio.Semaphore(6)

        async def _synth_one(idx: int, seg_text: str, seg_rate: float) -> tuple[int, bytes, list[WordBoundary]]:
            async with sem:
                mp3_bytes, bnds = await self._stream_edge_mp3(seg_text, voice, seg_rate)
            pcm = await asyncio.to_thread(decode_mp3_bytes_to_pcm, mp3_bytes, SAMPLE_RATE)
            return idx, pcm, bnds

        tasks = [
            _synth_one(i, seg_text, seg_rate)
            for i, (seg_text, seg_rate, _) in enumerate(non_empty)
        ]
        results = sorted(await asyncio.gather(*tasks), key=lambda item: item[0])

        stitched_pcm = bytearray()
        all_boundaries: list[WordBoundary] = []
        cumulative_samples = 0

        for idx, pcm, bnds in results:
            offset_ms = round(cumulative_samples * 1000 / SAMPLE_RATE)
            for b in bnds:
                all_boundaries.append(
                    WordBoundary(
                        word=b.word,
                        start_ms=b.start_ms + offset_ms,
                        end_ms=b.end_ms + offset_ms,
                    )
                )

            stitched_pcm.extend(pcm)
            cumulative_samples += len(pcm) // 2

            pause_ms = non_empty[idx][2]
            if pause_ms > 0 and idx < len(results) - 1:
                sil = make_silence_pcm(pause_ms, SAMPLE_RATE)
                stitched_pcm.extend(sil)
                cumulative_samples += len(sil) // 2

        duration_ms = await asyncio.to_thread(
            encode_pcm_to_mp3, bytes(stitched_pcm), output_path, SAMPLE_RATE
        )

        return RawSynthesisResult(
            audio_path=output_path,
            duration_ms=duration_ms,
            boundaries=all_boundaries,
            aligned_by="word_boundary" if all_boundaries else "interpolated",
        )
