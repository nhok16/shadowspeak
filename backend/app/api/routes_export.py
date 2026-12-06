from __future__ import annotations

import io
import uuid
from typing import Literal

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

from app.config import AUDIO_DIR, EXPORT_DIR, UPLOAD_DIR
from app.models.schemas import ChunkInfo, SentenceInfo
from app.services.subtitles import generate_subtitles
from app.services.video_exporter import (
    ExportJobStatus,
    ExportVideoRequest,
    export_manager,
)

router = APIRouter(prefix="/api", tags=["export"])

_ALLOWED_IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
_MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10MB


class SubtitleExportRequest(BaseModel):
    format: Literal["srt", "vtt"] = "srt"
    mode: Literal["sentence", "chunk"] = "sentence"
    sentences: list[SentenceInfo]
    chunks: list[ChunkInfo] = []
    title: str = "shadowspeak"


@router.post("/export-video/upload-asset")
async def upload_video_asset(file: UploadFile = File(...)) -> dict[str, str]:
    """Upload a background image or logo image for YouTube video export (PNG/JPG/WEBP <= 10MB)."""
    orig_name = file.filename or "asset.png"
    ext = "." + orig_name.rsplit(".", 1)[-1].lower() if "." in orig_name else ".png"
    if ext not in _ALLOWED_IMG_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Định dạng ảnh không hỗ trợ. Vui lòng chọn ảnh PNG, JPG hoặc WEBP.",
        )

    data = await file.read()
    if not data or len(data) > _MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Ảnh trống hoặc vượt quá giới hạn 10MB.",
        )

    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail="Tệp tải lên không phải là ảnh PNG/JPG/WEBP hợp lệ.",
        ) from exc

    asset_id = f"{uuid.uuid4().hex[:16]}{ext}"
    (UPLOAD_DIR / asset_id).write_bytes(data)
    return {"asset_id": asset_id, "filename": orig_name}


@router.post("/export-video", response_model=ExportJobStatus)
async def start_export_video(req: ExportVideoRequest) -> ExportJobStatus:
    return export_manager.create_job(req)


@router.get("/export-video/{job_id}", response_model=ExportJobStatus)
async def get_export_status(job_id: str) -> ExportJobStatus:
    job = export_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Không tìm thấy tác vụ xuất video.")
    return job


@router.get("/export-video/{job_id}/download")
async def download_exported_video(job_id: str) -> FileResponse:
    job = export_manager.get_job(job_id)
    if not job or job.status != "completed" or not job.filename:
        raise HTTPException(status_code=404, detail="Video chưa sẵn sàng hoặc không tồn tại.")
    path = EXPORT_DIR / job.filename
    if not path.exists():
        raise HTTPException(status_code=404, detail="Tệp video đã bị xoá.")
    return FileResponse(path, media_type="video/mp4", filename=job.filename)


@router.post("/export-subtitles")
async def export_subtitles_endpoint(req: SubtitleExportRequest) -> Response:
    content = generate_subtitles(
        sentences=req.sentences,
        chunks=req.chunks,
        fmt=req.format,
        mode=req.mode,
    )
    media_type = "text/vtt; charset=utf-8" if req.format == "vtt" else "application/x-subrip; charset=utf-8"
    safe_title = (
        "".join(c if (c.isascii() and (c.isalnum() or c in "-_")) else "_" for c in req.title)
        .strip("_")[:40]
        or "shadowspeak"
    )
    filename = f"{safe_title}_{req.mode}.{req.format}"
    return Response(
        content=content.encode("utf-8"),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export-mp3/{audio_key}")
async def export_mp3_endpoint(audio_key: str) -> FileResponse:
    if not audio_key.isalnum():
        raise HTTPException(status_code=400, detail="Mã audio không hợp lệ.")
    path = AUDIO_DIR / f"{audio_key}.mp3"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy file MP3.")
    return FileResponse(
        path,
        media_type="audio/mpeg",
        filename=f"shadowspeak_{audio_key[:8]}.mp3",
    )
