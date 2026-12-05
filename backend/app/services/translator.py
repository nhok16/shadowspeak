from __future__ import annotations

import asyncio
import hashlib
import logging

import httpx

from app.db import get_cached_translation, save_cached_translation

logger = logging.getLogger(__name__)


class TranslationError(Exception):
    """Raised when sentence translation fails across all providers."""


async def _translate_via_google_gtx(client: httpx.AsyncClient, text: str) -> str | None:
    try:
        resp = await client.get(
            "https://translate.googleapis.com/translate_a/single",
            params={"client": "gtx", "sl": "en", "tl": "vi", "dt": "t", "q": text},
            timeout=10.0,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        if not isinstance(data, list) or not data or not isinstance(data[0], list):
            return None
        joined = "".join(str(seg[0]) for seg in data[0] if isinstance(seg, list) and seg and seg[0])
        return joined.strip() or None
    except Exception as exc:
        logger.debug("Google gtx translation failed: %s", exc)
        return None


async def _translate_via_mymemory(client: httpx.AsyncClient, text: str) -> str | None:
    try:
        resp = await client.get(
            "https://api.mymemory.translated.net/get",
            params={"q": text, "langpair": "en|vi"},
            timeout=10.0,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        translated = str(data.get("responseData", {}).get("translatedText", "")).strip()
        if not translated or translated.upper().startswith("MYMEMORY WARNING"):
            return None
        return translated
    except Exception as exc:
        logger.debug("MyMemory translation failed: %s", exc)
        return None


async def translate_sentences_en_to_vi(sentences: list[str]) -> list[str]:
    """Translate English sentences to Vietnamese via Google gtx -> MyMemory fallback with SQLite cache."""
    sem = asyncio.Semaphore(3)

    async with httpx.AsyncClient(follow_redirects=True) as client:
        async def _one(sentence: str) -> str:
            clean = sentence.strip()
            if not clean:
                return ""
            key = hashlib.sha256(clean.encode("utf-8")).hexdigest()[:32]
            cached = get_cached_translation(key)
            if cached is not None:
                return cached

            async with sem:
                translated = await _translate_via_google_gtx(client, clean)
                if not translated:
                    translated = await _translate_via_mymemory(client, clean)

            if not translated:
                raise TranslationError(
                    "Không thể dịch sang tiếng Việt (kiểm tra kết nối mạng hoặc thử lại sau)."
                )
            save_cached_translation(key, clean, translated)
            return translated

        return list(await asyncio.gather(*(_one(s) for s in sentences)))
