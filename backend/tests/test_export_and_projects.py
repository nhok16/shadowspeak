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

        # Empty/whitespace rename rejected (422)
        bad_rename = client.patch(f"/api/projects/{pid}", json={"title": "   "})
        assert bad_rename.status_code == 422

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


def test_gzip_and_cache_control_headers() -> None:
    with TestClient(app) as client:
        voices_resp = client.get("/api/voices", headers={"Accept-Encoding": "gzip"})
        assert voices_resp.status_code == 200
        assert "max-age=86400" in voices_resp.headers.get("cache-control", "")

        long_text = " ".join(["Dr. Lin paid $5 at 7:30am in 2025 for fresh coffee."] * 12)
        norm_resp = client.post(
            "/api/normalize",
            json={"text": long_text},
            headers={"Accept-Encoding": "gzip"},
        )
        assert norm_resp.status_code == 200
        assert norm_resp.headers.get("content-encoding") == "gzip"


def test_decode_mp3_bytes_to_pcm_matches_file_decode(tmp_path) -> None:
    from app.services.audio_utils import SAMPLE_RATE, decode_mp3_bytes_to_pcm, decode_to_pcm, encode_pcm_to_mp3, make_silence_pcm

    pcm_in = make_silence_pcm(400, SAMPLE_RATE)
    mp3_path = tmp_path / "sample.mp3"
    encode_pcm_to_mp3(pcm_in, mp3_path, SAMPLE_RATE)
    mp3_bytes = mp3_path.read_bytes()

    pcm_from_file = decode_to_pcm(mp3_path, SAMPLE_RATE)
    pcm_from_pipe = decode_mp3_bytes_to_pcm(mp3_bytes, SAMPLE_RATE)
    assert len(pcm_from_pipe) > 0
    # Non-seekable pipe:0 may retain up to ~15ms of LAME Xing trailing padding vs file seek
    diff_ms = abs(len(pcm_from_pipe) - len(pcm_from_file)) / 2 / SAMPLE_RATE * 1000
    assert diff_ms <= 20.0, f"PCM duration delta too large: {diff_ms:.1f}ms"
    assert pcm_from_pipe[: len(pcm_from_file)] == pcm_from_file


def test_upload_video_asset_validates_real_image() -> None:
    import io
    from PIL import Image

    with TestClient(app) as client:
        # Corrupt / spoofed PNG bytes should be rejected with 400
        bad_resp = client.post(
            "/api/export-video/upload-asset",
            files={"file": ("spoofed.png", b"not-a-real-image-payload", "image/png")},
        )
        assert bad_resp.status_code == 400

        # Valid 2x2 PNG should be accepted
        buf = io.BytesIO()
        Image.new("RGB", (2, 2), color=(99, 102, 241)).save(buf, format="PNG")
        ok_resp = client.post(
            "/api/export-video/upload-asset",
            files={"file": ("valid.png", buf.getvalue(), "image/png")},
        )
        assert ok_resp.status_code == 200
        assert ok_resp.json()["asset_id"].endswith(".png")


def test_voices_include_four_bright_young_female_voices_with_ava_default() -> None:
    with TestClient(app) as client:
        resp = client.get("/api/voices")
        assert resp.status_code == 200
        voices = resp.json()
        assert len(voices) == 10
        assert voices[0]["id"] == "en-US-AvaNeural"
        assert voices[0]["tag_vi"] == "Trẻ · Sáng"
        ids = {v["id"] for v in voices}
        for expected in (
            "en-US-AvaNeural",
            "en-US-EmmaNeural",
            "en-US-AnaNeural",
            "en-GB-LibbyNeural",
        ):
            assert expected in ids


def test_score_word_api_endpoint() -> None:
    with TestClient(app) as client:
        resp = client.post(
            "/api/score-word",
            json={"target_word": "worked", "spoken_candidates": ["work"]},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["target_word"] == "worked"
        assert data["score"] < 85
        assert data["passed"] is False
        assert any("/t/" in issue for issue in data["issues_vi"])

        ok_resp = client.post(
            "/api/score-word",
            json={"target_word": "worked", "spoken_candidates": ["worked"]},
        )
        assert ok_resp.status_code == 200
        assert ok_resp.json()["score"] == 100
        assert ok_resp.json()["passed"] is True


def test_video_builtin_bg_preset_validation_and_canvas_render() -> None:
    from PIL import ImageFont
    from app.services.video_exporter import BUILTIN_BG_DIR, ExportVideoRequest, THEMES, _build_base_canvas

    for slug in ("sunset-clouds", "misty-forest", "sakura-breeze", "dawn-lake", "starry-night"):
        assert (BUILTIN_BG_DIR / f"{slug}.jpg").exists(), f"Missing bundled preset {slug}.jpg"

    req = ExportVideoRequest(text="Hello world.", bg_preset="sakura-breeze")
    assert req.bg_preset == "sakura-breeze"
    canvas = _build_base_canvas(
        1280,
        720,
        THEMES["midnight"],
        None,
        None,
        "sakura-breeze",
        None,
        "ShadowSpeak Test",
        84,
        ImageFont.load_default(),
    )
    assert canvas.size == (1280, 720)

    with TestClient(app) as client:
        bad = client.post(
            "/api/export-video",
            json={"text": "Hello world.", "bg_preset": "../etc/passwd"},
        )
        assert bad.status_code == 422
