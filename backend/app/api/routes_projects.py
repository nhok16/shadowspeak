from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.db import (
    create_project_db,
    delete_project_db,
    get_project_db,
    list_projects_db,
    update_project_db,
)

router = APIRouter(prefix="/api/projects", tags=["projects"])


class ProjectCreateRequest(BaseModel):
    title: str = Field(default="", max_length=120)
    original_text: str = Field(..., min_length=1, max_length=5000)
    normalized_text: str = ""
    settings: dict[str, Any] = Field(default_factory=dict)
    result: dict[str, Any] | None = None
    audio_key: str | None = None


class ProjectUpdateRequest(BaseModel):
    title: str | None = Field(default=None, max_length=120)
    original_text: str | None = Field(default=None, max_length=5000)
    normalized_text: str | None = None
    settings: dict[str, Any] | None = None
    result: dict[str, Any] | None = None
    audio_key: str | None = None


def _auto_title(text: str) -> str:
    words = text.strip().split()
    snippet = " ".join(words[:7])
    return (snippet + "...") if len(words) > 7 else (snippet or "Bài luyện mới")


@router.get("")
async def list_projects() -> list[dict[str, Any]]:
    return list_projects_db()


@router.get("/{project_id}")
async def get_project(project_id: str) -> dict[str, Any]:
    proj = get_project_db(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài luyện đã lưu.")
    return proj


@router.post("", status_code=201)
async def create_project(req: ProjectCreateRequest) -> dict[str, Any]:
    title = req.title.strip() or _auto_title(req.original_text)
    return create_project_db(
        title=title,
        original_text=req.original_text.strip(),
        normalized_text=req.normalized_text.strip() or req.original_text.strip(),
        settings=req.settings,
        result=req.result,
        audio_key=req.audio_key,
    )


@router.patch("/{project_id}")
async def update_project(project_id: str, req: ProjectUpdateRequest) -> dict[str, Any]:
    clean_title: str | None = None
    if req.title is not None:
        clean_title = req.title.strip()
        if not clean_title:
            raise HTTPException(status_code=422, detail="Tên bài luyện không được để trống.")

    updated = update_project_db(
        project_id=project_id,
        title=clean_title,
        original_text=req.original_text.strip() if req.original_text is not None else None,
        normalized_text=req.normalized_text.strip() if req.normalized_text is not None else None,
        settings=req.settings,
        result=req.result,
        audio_key=req.audio_key,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài luyện để cập nhật.")
    return updated


@router.delete("/{project_id}")
async def delete_project(project_id: str) -> dict[str, bool]:
    deleted = delete_project_db(project_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài luyện để xoá.")
    return {"deleted": True}
