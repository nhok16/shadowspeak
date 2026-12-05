from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from app.api.routes_export import router as export_router
from app.api.routes_projects import router as projects_router
from app.api.routes_tts import router as tts_router
from app.db import init_db

logger = logging.getLogger(__name__)


def _prewarm_nlp_resources() -> None:
    """Warm up cmudict and spaCy in a background thread so the first /api/synthesize is fast."""
    try:
        from app.services.nlp_analyzer import get_spacy_nlp
        from app.services.phonetics import _get_cmudict

        _get_cmudict()
        get_spacy_nlp()
    except Exception as exc:
        logger.debug("Background NLP prewarm skipped: %s", exc)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    warmup_task = asyncio.create_task(asyncio.to_thread(_prewarm_nlp_resources))
    try:
        yield
    finally:
        if not warmup_task.done():
            warmup_task.cancel()


app = FastAPI(
    title="ShadowSpeak API",
    version="1.0.0",
    description="Backend đồng bộ âm thanh-văn bản và luyện shadowing tiếng Anh cho người Việt",
    lifespan=lifespan,
)

_extra_origins = [
    o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()
]

app.add_middleware(GZipMiddleware, minimum_size=1000)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
        *_extra_origins,
    ],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    messages: list[str] = []
    for err in exc.errors():
        msg = err.get("msg", "Dữ liệu đầu vào không hợp lệ.")
        if msg.startswith("Value error, "):
            msg = msg.removeprefix("Value error, ")
        messages.append(msg)
    return JSONResponse(status_code=422, content={"detail": " ".join(messages)})


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "shadowspeak"}


app.include_router(tts_router)
app.include_router(export_router)
app.include_router(projects_router)
