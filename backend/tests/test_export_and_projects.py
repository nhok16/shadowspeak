from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app
from app.models.schemas import ChunkInfo, SentenceInfo
from app.services.subtitles import generate_subtitles


def test_subtitle_generation_srt_and_vtt() -> None:
    sentences = [
        SentenceInfo(index=0, text="Hello world.", start_word_idx=0, end_word_idx=1, start_ms=100, end_ms=1250),
        SentenceInfo(index=1, text="Practice every day.", start_word_idx=2, end_word_idx=4, start_ms=1500, end_ms=3100),
    ]
    chunks = [
        ChunkInfo(index=0, sentence_index=0, text="Hello world.", start_word_idx=0, end_word_idx=1, start_ms=100, end_ms=1250),
        ChunkInfo(index=1, sentence_index=1, text="Practice", start_word_idx=2, end_word_idx=2, start_ms=1500, end_ms=2100),
        ChunkInfo(index=2, sentence_index=1, text="every day.", start_word_idx=3, end_word_idx=4, start_ms=2200, end_ms=3100),
    ]

    srt_sent = generate_subtitles(sentences, chunks, fmt="srt", mode="sentence")
    assert "00:00:00,100 --> 00:00:01,250" in srt_sent
    assert "Practice every day." in srt_sent

    vtt_chunk = generate_subtitles(sentences, chunks, fmt="vtt", mode="chunk")
    assert vtt_chunk.startswith("WEBVTT")
    assert "00:00:02.200 --> 00:00:03.100" in vtt_chunk
    assert "every day." in vtt_chunk

    # Verify HTTP endpoint handles Vietnamese Unicode titles cleanly in Content-Disposition
    with TestClient(app) as client:
        resp = client.post(
            "/api/export-subtitles",
            json={
                "format": "srt",
                "mode": "chunk",
                "title": "ShadowSpeak · Luyện Nói Tiếng Anh",
                "sentences": [s.model_dump() for s in sentences],
                "chunks": [c.model_dump() for c in chunks],
            },
        )
        assert resp.status_code == 200
        assert "00:00:02,200 --> 00:00:03,100" in resp.text
        assert "attachment; filename=" in resp.headers["content-disposition"]


def test_projects_sqlite_crud_roundtrip() -> None:
    with TestClient(app) as client:
        # Create
        created = client.post(
            "/api/projects",
            json={
                "title": "Unit Test Lesson",
                "original_text": "Dr. Lin paid $5 for coffee.",
                "normalized_text": "Doctor Lin paid five dollars for coffee.",
                "settings": {"voice": "en-US-JennyNeural", "rate": 0.8},
            },
        )
        assert created.status_code == 201
        pid = created.json()["id"]

        # List
        listed = client.get("/api/projects")
        assert listed.status_code == 200
        assert any(p["id"] == pid for p in listed.json())

        # Rename
        renamed = client.patch(f"/api/projects/{pid}", json={"title": "Renamed Lesson"})
        assert renamed.status_code == 200
        assert renamed.json()["title"] == "Renamed Lesson"

        # Delete
        deleted = client.delete(f"/api/projects/{pid}")
        assert deleted.status_code == 200
        assert deleted.json()["deleted"] is True

        # Confirm gone
        gone = client.get(f"/api/projects/{pid}")
        assert gone.status_code == 404


def test_export_video_rejects_path_traversal_asset_ids() -> None:
    with TestClient(app) as client:
        for bad_id in ("../../etc/passwd", "../secret.png", "not-a-hex-id.png", "abc/def.jpg"):
            resp = client.post(
                "/api/export-video",
                json={
                    "text": "Hello world.",
                    "bg_image_id": bad_id,
                    "quality": "720p",
                },
            )
            assert resp.status_code == 422, f"Expected 422 for bad asset id {bad_id!r}, got {resp.status_code}"
