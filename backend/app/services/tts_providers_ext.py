from __future__ import annotations

import asyncio
import os
from pathlib import Path

import httpx

from app.models.schemas import VoiceInfo
from app.services.audio_utils import probe_audio_duration_ms
from app.services.forced_aligner import ForcedAligner
from app.services.tts_base import (
    RawSynthesisResult,
    SSMLBuilder,
    TTSError,
    TTSProvider,
    TTSVoiceError,
)
from app.services.tts_edge import CURATED_EDGE_VOICES, EdgeTTSProvider


class AzureSpeechProvider(TTSProvider):
    """
    Drop-in Azure Cognitive Services Speech provider with full W3C SSML support
    (<break>, <phoneme alphabet="ipa">, <emphasis>, <prosody>).
    Configure AZURE_SPEECH_KEY and AZURE_SPEECH_REGION to activate.
    """

    name = "azure"
    supports_word_boundary = True
    supports_ssml = True

    def list_voices(self) -> list[VoiceInfo]:
        return list(CURATED_EDGE_VOICES)

    async def synthesize(
        self,
        text: str,
        voice: str,
        rate: float,
        output_path: Path,
        ssml_override: str | None = None,
    ) -> RawSynthesisResult:
        key = os.getenv("AZURE_SPEECH_KEY")
        region = os.getenv("AZURE_SPEECH_REGION")
        if not key or not region:
            raise TTSError(
                "Chưa cấu hình AZURE_SPEECH_KEY và AZURE_SPEECH_REGION cho nhà cung cấp Azure."
            )
        voice_info = self.validate_voice(voice)
        ssml = ssml_override or SSMLBuilder.build(
            voice=voice_info.id,
            rate=rate,
            locale=voice_info.locale,
            elements=[{"type": "text", "text": text}],
        )
        url = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
        headers = {
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
        }
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(url, content=ssml.encode("utf-8"), headers=headers)
            if resp.status_code != 200:
                raise TTSError(f"Azure Speech trả về mã lỗi HTTP {resp.status_code}.")
            output_path.write_bytes(resp.content)

        duration_ms = probe_audio_duration_ms(output_path)
        boundaries = await asyncio.to_thread(ForcedAligner().align, output_path, text)
        return RawSynthesisResult(
            audio_path=output_path,
            duration_ms=duration_ms,
            boundaries=boundaries,
            aligned_by="forced_alignment" if boundaries else "interpolated",
        )


class OpenAITTSProvider(TTSProvider):
    """OpenAI TTS provider adapter using faster-whisper forced alignment for word timestamps."""

    name = "openai"
    supports_word_boundary = False
    supports_ssml = False

    def list_voices(self) -> list[VoiceInfo]:
        return [
            VoiceInfo(
                id="alloy",
                name="Alloy (OpenAI)",
                locale="en-US",
                accent="US",
                gender="female",
                description_vi="Giọng OpenAI trung tính, rõ ràng",
                preview_url="/api/voices/alloy/preview",
            ),
            VoiceInfo(
                id="onyx",
                name="Onyx (OpenAI)",
                locale="en-US",
                accent="US",
                gender="male",
                description_vi="Giọng OpenAI nam trầm ấm",
                preview_url="/api/voices/onyx/preview",
            ),
        ]

    async def synthesize(
        self,
        text: str,
        voice: str,
        rate: float,
        output_path: Path,
    ) -> RawSynthesisResult:
        api_key = os.getenv("OPENAI_API_KEY")
        if not api_key:
            raise TTSError("Chưa cấu hình OPENAI_API_KEY để sử dụng OpenAI TTS.")
        self.validate_voice(voice)
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                "https://api.openai.com/v1/audio/speech",
                headers={"Authorization": f"Bearer {api_key}"},
                json={"model": "gpt-4o-mini-tts", "voice": voice, "input": text, "speed": rate},
            )
            if resp.status_code != 200:
                raise TTSError(f"OpenAI TTS trả về lỗi HTTP {resp.status_code}.")
            output_path.write_bytes(resp.content)

        duration_ms = probe_audio_duration_ms(output_path)
        boundaries = await asyncio.to_thread(ForcedAligner().align, output_path, text)
        return RawSynthesisResult(
            audio_path=output_path,
            duration_ms=duration_ms,
            boundaries=boundaries,
            aligned_by="forced_alignment",
        )


class ElevenLabsProvider(TTSProvider):
    """ElevenLabs provider adapter using faster-whisper forced alignment."""

    name = "elevenlabs"
    supports_word_boundary = False
    supports_ssml = False

    def list_voices(self) -> list[VoiceInfo]:
        return []

    async def synthesize(
        self,
        text: str,
        voice: str,
        rate: float,
        output_path: Path,
    ) -> RawSynthesisResult:
        api_key = os.getenv("ELEVENLABS_API_KEY")
        if not api_key:
            raise TTSError("Chưa cấu hình ELEVENLABS_API_KEY để sử dụng ElevenLabs.")
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{voice}",
                headers={"xi-api-key": api_key, "Accept": "audio/mpeg"},
                json={"text": text, "model_id": "eleven_multilingual_v2"},
            )
            if resp.status_code != 200:
                raise TTSError(f"ElevenLabs trả về lỗi HTTP {resp.status_code}.")
            output_path.write_bytes(resp.content)

        duration_ms = probe_audio_duration_ms(output_path)
        boundaries = await asyncio.to_thread(ForcedAligner().align, output_path, text)
        return RawSynthesisResult(
            audio_path=output_path,
            duration_ms=duration_ms,
            boundaries=boundaries,
            aligned_by="forced_alignment",
        )


_PROVIDERS: dict[str, TTSProvider] = {
    "edge": EdgeTTSProvider(),
    "azure": AzureSpeechProvider(),
    "openai": OpenAITTSProvider(),
    "elevenlabs": ElevenLabsProvider(),
}


def get_tts_provider(name: str = "edge") -> TTSProvider:
    provider = _PROVIDERS.get(name.lower())
    if provider is None:
        raise TTSVoiceError(f"Nhà cung cấp TTS '{name}' không được hỗ trợ.")
    return provider
