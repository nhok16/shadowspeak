from __future__ import annotations

import asyncio
import gc
import logging
import re
import subprocess
import tempfile
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from PIL import Image, ImageDraw, ImageFont, ImageOps
from pydantic import BaseModel, Field, field_validator

from app.config import AUDIO_DIR, EXPORT_DIR, UPLOAD_DIR, resolve_ffmpeg
from app.models.schemas import (
    FinalConsonantCategory,
    FinalConsonantMode,
    SynthesizeRequest,
    SynthesizeResponse,
    WordToken,
)
from app.services.audio_utils import SAMPLE_RATE, decode_to_pcm, encode_pcm_to_mp3, make_silence_pcm

logger = logging.getLogger(__name__)

AspectRatio = Literal["16:9", "9:16"]
VideoQuality = Literal["720p", "1080p"]
VideoTheme = Literal["midnight", "warm_studio", "clean_light", "youtube_bold"]
ChunkStyle = Literal["slash", "tint"]
BackgroundPreset = Literal[
    "sunset-clouds",
    "misty-forest",
    "sakura-breeze",
    "dawn-lake",
    "starry-night",
]

BUILTIN_BG_DIR = Path(__file__).resolve().parent.parent / "assets" / "backgrounds"
_RE_ASSET_ID = re.compile(r"^[a-f0-9]{16}\.(png|jpg|jpeg|webp)$")
_TMP_TTL_SECONDS = 2 * 3600
_MAX_JOBS_KEPT = 40


class ExportVideoRequest(BaseModel):
    text: str = Field(..., min_length=1)
    normalized_text: str | None = None
    voice: str = "en-US-AvaNeural"
    rate: float = Field(default=1.0, ge=0.5, le=1.5)
    provider: str = "edge"
    final_consonant_mode: FinalConsonantMode = "off"
    enhance_stress: bool = False
    chunk_mode: bool = False
    chunk_pause_ms: int = Field(default=450, ge=200, le=1000)
    custom_chunk_breaks: list[int] | None = None

    # Video options
    aspect_ratio: AspectRatio = "16:9"
    quality: VideoQuality = "720p"
    theme: VideoTheme = "midnight"
    bg_color: str | None = None
    bg_preset: BackgroundPreset | None = None
    bg_image_id: str | None = None
    logo_image_id: str | None = None
    title: str = "ShadowSpeak · Luyện Nói Tiếng Anh"
    include_intro: bool = True
    two_pass: bool = False
    show_ipa: bool = True
    show_final_consonants: bool = True
    show_chunks: bool = False
    chunk_display_style: ChunkStyle = "slash"
    show_sentence_stress: bool = False

    @field_validator("bg_image_id", "logo_image_id")
    @classmethod
    def validate_asset_id(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        if not _RE_ASSET_ID.match(v):
            raise ValueError("Mã tệp ảnh nền hoặc logo không hợp lệ.")
        return v


class ExportJobStatus(BaseModel):
    job_id: str
    status: Literal["queued", "running", "completed", "failed"]
    progress: int = 0
    stage_label: str = "Đang khởi tạo..."
    download_url: str | None = None
    filename: str | None = None
    error: str | None = None


@dataclass(frozen=True)
class ThemePalette:
    bg: tuple[int, int, int]
    header_bg: tuple[int, int, int, int]
    text_upcoming: tuple[int, int, int]
    text_past: tuple[int, int, int]
    text_func_upcoming: tuple[int, int, int]
    highlight_bg: tuple[int, int, int]
    highlight_text: tuple[int, int, int]
    ipa_color: tuple[int, int, int]
    ipa_active: tuple[int, int, int]
    accent: tuple[int, int, int]
    chunk_tint_a: tuple[int, int, int]
    chunk_tint_b: tuple[int, int, int]
    scrim: tuple[int, int, int, int]


THEMES: dict[VideoTheme, ThemePalette] = {
    "midnight": ThemePalette(
        bg=(11, 15, 25),
        header_bg=(18, 24, 38, 220),
        text_upcoming=(241, 245, 249),
        text_past=(100, 116, 139),
        text_func_upcoming=(156, 168, 186),
        highlight_bg=(79, 70, 229),
        highlight_text=(255, 255, 255),
        ipa_color=(148, 163, 184),
        ipa_active=(165, 180, 252),
        accent=(99, 102, 241),
        chunk_tint_a=(22, 34, 56),
        chunk_tint_b=(38, 30, 24),
        scrim=(11, 15, 25, 175),
    ),
    "warm_studio": ThemePalette(
        bg=(23, 18, 14),
        header_bg=(36, 28, 22, 225),
        text_upcoming=(248, 241, 231),
        text_past=(120, 106, 94),
        text_func_upcoming=(175, 160, 146),
        highlight_bg=(217, 119, 6),
        highlight_text=(255, 255, 255),
        ipa_color=(196, 181, 165),
        ipa_active=(253, 211, 77),
        accent=(245, 158, 11),
        chunk_tint_a=(42, 33, 24),
        chunk_tint_b=(32, 38, 44),
        scrim=(20, 14, 10, 180),
    ),
    "clean_light": ThemePalette(
        bg=(248, 250, 252),
        header_bg=(255, 255, 255, 235),
        text_upcoming=(15, 23, 42),
        text_past=(148, 163, 184),
        text_func_upcoming=(100, 116, 139),
        highlight_bg=(79, 70, 229),
        highlight_text=(255, 255, 255),
        ipa_color=(71, 85, 105),
        ipa_active=(79, 70, 229),
        accent=(79, 70, 229),
        chunk_tint_a=(224, 242, 254),
        chunk_tint_b=(254, 243, 199),
        scrim=(248, 250, 252, 195),
    ),
    "youtube_bold": ThemePalette(
        bg=(9, 9, 11),
        header_bg=(24, 24, 27, 230),
        text_upcoming=(250, 250, 250),
        text_past=(113, 113, 122),
        text_func_upcoming=(161, 161, 170),
        highlight_bg=(234, 179, 8),
        highlight_text=(9, 9, 11),
        ipa_color=(161, 161, 170),
        ipa_active=(250, 204, 21),
        accent=(234, 179, 8),
        chunk_tint_a=(30, 30, 38),
        chunk_tint_b=(42, 34, 18),
        scrim=(9, 9, 11, 180),
    ),
}

FC_COLORS_DARK: dict[FinalConsonantCategory, tuple[int, int, int]] = {
    "plosive": (251, 191, 36),       # Amber
    "sibilant": (34, 211, 238),      # Cyan
    "fricative": (251, 113, 133),    # Rose
    "nasal_lateral": (52, 211, 153), # Emerald
}

FC_COLORS_LIGHT: dict[FinalConsonantCategory, tuple[int, int, int]] = {
    "plosive": (217, 119, 6),
    "sibilant": (8, 145, 178),
    "fricative": (225, 29, 72),
    "nasal_lateral": (5, 150, 105),
}


def _parse_hex_color(hex_str: str | None) -> tuple[int, int, int] | None:
    if not hex_str:
        return None
    s = hex_str.strip().lstrip("#")
    if len(s) != 6:
        return None
    try:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    except ValueError:
        return None


def _resolve_font_paths() -> tuple[str | None, str | None]:
    """Find IPA- & Vietnamese-capable Regular and Bold TrueType fonts across Windows/Linux/macOS."""
    candidates = [
        # Windows (Segoe UI has complete IPA + Vietnamese glyph sets)
        ("C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/segoeuib.ttf"),
        ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
        # Linux / Docker (DejaVu Sans / Noto Sans)
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"),
        # macOS
        ("/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
    ]
    for reg, bold in candidates:
        if Path(reg).exists():
            return reg, bold if Path(bold).exists() else reg
    return None, None


def _load_font(path: str | None, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    if path:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            pass
    return ImageFont.load_default()


@dataclass
class LaidOutWord:
    word: WordToken
    x: int
    y: int
    width: int
    text_width: int
    ipa_width: int
    slash_before: bool = False
    pre_text: str = ""
    tail_text: str = ""
    post_text: str = ""
    pre_w_reg: int = 0
    pre_w_bold: int = 0
    tail_w_bold: int = 0
    badge_w: int = 0


@dataclass
class LaidOutLine:
    y: int
    height: int
    words: list[LaidOutWord] = field(default_factory=list)


@dataclass
class PassTimeline:
    label: str
    pill_w: int
    start_ms: int
    end_ms: int
    words: list[WordToken]
    lines: list[LaidOutLine]
    word_to_line_y: dict[int, int]
    show_chunks: bool


def _layout_words(
    words: list[WordToken],
    canvas_w: int,
    margin_x: int,
    word_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    word_bold_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    ipa_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    badge_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    show_ipa: bool,
    show_fc: bool,
    show_chunks: bool,
    chunk_style: ChunkStyle,
    line_step: int,
    para_gap: int,
) -> tuple[list[LaidOutLine], dict[int, int]]:
    max_w = canvas_w - margin_x * 2
    space_w = int(word_font.getlength(" ")) + 10
    slash_w = int(word_font.getlength(" / ")) + 10 if (show_chunks and chunk_style == "slash") else 0

    lines: list[LaidOutLine] = []
    word_to_line_y: dict[int, int] = {}

    cur_y = 0
    cur_line = LaidOutLine(y=cur_y, height=line_step)
    cur_x = margin_x

    for idx, w in enumerate(words):
        slash_before = (
            show_chunks
            and chunk_style == "slash"
            and idx > 0
            and w.chunk_index != words[idx - 1].chunk_index
            and w.sentence_index == words[idx - 1].sentence_index
        )
        t_w = int(word_font.getlength(w.display))
        fc = w.final_consonant if show_fc else None
        badge_box_w = 0
        badge_inner_w = 0
        pre_text = ""
        tail_text = ""
        post_text = ""
        pre_w_reg = 0
        pre_w_bold = 0
        tail_w_bold = 0

        if fc:
            pre_text = w.display[: fc.letters_start]
            tail_text = w.display[fc.letters_start : fc.letters_end]
            post_text = w.display[fc.letters_end :]
            if pre_text:
                pre_w_reg = int(word_font.getlength(pre_text))
                pre_w_bold = int(word_bold_font.getlength(pre_text))
            if tail_text:
                tail_w_bold = int(word_bold_font.getlength(tail_text))
            if fc.suffix_ipa:
                badge_inner_w = int(badge_font.getlength(fc.suffix_ipa)) + 10
                badge_box_w = badge_inner_w + 4

        ipa_w = int(ipa_font.getlength(w.ipa)) if (show_ipa and w.ipa) else 0
        box_w = max(t_w + badge_box_w, ipa_w) + 12

        extra = slash_w if slash_before else 0
        if cur_line.words and (cur_x + extra + box_w) > (margin_x + max_w):
            lines.append(cur_line)
            cur_y += line_step
            cur_line = LaidOutLine(y=cur_y, height=line_step)
            cur_x = margin_x
            extra = 0

        if extra > 0:
            cur_x += extra

        cur_line.words.append(
            LaidOutWord(
                word=w,
                x=cur_x,
                y=cur_y,
                width=box_w,
                text_width=t_w,
                ipa_width=ipa_w,
                slash_before=slash_before and extra > 0,
                pre_text=pre_text,
                tail_text=tail_text,
                post_text=post_text,
                pre_w_reg=pre_w_reg,
                pre_w_bold=pre_w_bold,
                tail_w_bold=tail_w_bold,
                badge_w=badge_inner_w,
            )
        )
        word_to_line_y[w.index] = cur_y
        cur_x += box_w + space_w

        if w.paragraph_break_after:
            lines.append(cur_line)
            cur_y += line_step + para_gap
            cur_line = LaidOutLine(y=cur_y, height=line_step)
            cur_x = margin_x

    if cur_line.words:
        lines.append(cur_line)

    return lines, word_to_line_y


def _find_word_idx(words: list[WordToken], t_ms: int) -> int:
    if not words or t_ms < words[0].start_ms:
        return -1
    lo, hi = 0, len(words) - 1
    best = 0
    while lo <= hi:
        mid = (lo + hi) >> 1
        w = words[mid]
        if t_ms < w.start_ms:
            hi = mid - 1
        elif t_ms > w.end_ms:
            best = mid
            lo = mid + 1
        else:
            return mid
    return best


def _build_base_canvas(
    width: int,
    height: int,
    palette: ThemePalette,
    bg_color_override: tuple[int, int, int] | None,
    bg_image_id: str | None,
    bg_preset: BackgroundPreset | None,
    logo_image_id: str | None,
    title: str,
    header_h: int,
    title_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
) -> Image.Image:
    base_rgb = bg_color_override or palette.bg
    img = Image.new("RGBA", (width, height), (*base_rgb, 255))

    bg_path: Path | None = None
    if bg_image_id:
        candidate = UPLOAD_DIR / bg_image_id
        if candidate.exists():
            bg_path = candidate
    elif bg_preset:
        candidate = BUILTIN_BG_DIR / f"{bg_preset}.jpg"
        if candidate.exists():
            bg_path = candidate

    if bg_path is not None:
        try:
            bg_img = Image.open(bg_path).convert("RGBA")
            fitted = ImageOps.fit(bg_img, (width, height), method=Image.Resampling.LANCZOS)
            img.paste(fitted, (0, 0))
            scrim = Image.new("RGBA", (width, height), palette.scrim)
            img = Image.alpha_composite(img, scrim)
        except Exception as exc:
            logger.warning("Could not load background image %s: %s", bg_path.name, exc)

    # Top header bar
    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    odraw.rectangle([(0, 0), (width, header_h)], fill=palette.header_bg)
    odraw.line([(0, header_h), (width, header_h)], fill=(*palette.accent, 110), width=2)
    img = Image.alpha_composite(img, overlay)

    draw = ImageDraw.Draw(img)
    text_x = 56
    if logo_image_id:
        logo_path = UPLOAD_DIR / logo_image_id
        if logo_path.exists():
            try:
                logo = Image.open(logo_path).convert("RGBA")
                max_logo_h = header_h - 32
                logo.thumbnail((max_logo_h * 2, max_logo_h), Image.Resampling.LANCZOS)
                ly = (header_h - logo.height) // 2
                img.paste(logo, (text_x, ly), logo)
                text_x += logo.width + 22
            except Exception as exc:
                logger.warning("Could not load logo %s: %s", logo_image_id, exc)

    draw.text((text_x, (header_h - 34) // 2), title[:68], font=title_font, fill=palette.text_upcoming)
    return img.convert("RGB")


def _render_card_frame(
    base_rgb: Image.Image,
    width: int,
    height: int,
    palette: ThemePalette,
    heading: str,
    subheading: str,
    big_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    sub_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
) -> bytes:
    frame = base_rgb.copy()
    draw = ImageDraw.Draw(frame)

    # Centered title card
    h_w = draw.textlength(heading, font=big_font)
    s_w = draw.textlength(subheading, font=sub_font)
    cy = height // 2 - 55

    # Subtle accent bar above heading
    bar_w = 120
    draw.rounded_rectangle(
        [(width // 2 - bar_w // 2, cy - 34), (width // 2 + bar_w // 2, cy - 26)],
        radius=4,
        fill=palette.accent,
    )
    draw.text(((width - h_w) / 2, cy), heading, font=big_font, fill=palette.text_upcoming)
    draw.text(((width - s_w) / 2, cy + 88), subheading, font=sub_font, fill=palette.ipa_color)
    return frame.tobytes()


class VideoExportManager:
    def __init__(self) -> None:
        self._jobs: dict[str, ExportJobStatus] = {}

    def get_job(self, job_id: str) -> ExportJobStatus | None:
        return self._jobs.get(job_id)

    def _cleanup_old_files(self) -> None:
        """Prune expired temporary exports/uploads and cap in-memory job history."""
        cutoff = time.time() - _TMP_TTL_SECONDS
        for folder in (EXPORT_DIR, UPLOAD_DIR):
            try:
                for p in folder.iterdir():
                    if p.is_file() and p.stat().st_mtime < cutoff:
                        p.unlink(missing_ok=True)
            except Exception:
                pass
        if len(self._jobs) > _MAX_JOBS_KEPT:
            for old_id in list(self._jobs.keys())[:-_MAX_JOBS_KEPT]:
                if self._jobs[old_id].status in ("completed", "failed"):
                    self._jobs.pop(old_id, None)

    def create_job(self, req: ExportVideoRequest) -> ExportJobStatus:
        self._cleanup_old_files()
        job_id = uuid.uuid4().hex[:16]
        job = ExportJobStatus(
            job_id=job_id,
            status="queued",
            progress=2,
            stage_label="Đang xếp hàng xử lý...",
        )
        self._jobs[job_id] = job
        asyncio.create_task(self._run_job(job_id, req))
        return job

    def _update(self, job_id: str, **kwargs: object) -> None:
        job = self._jobs.get(job_id)
        if not job:
            return
        for k, v in kwargs.items():
            setattr(job, k, v)

    async def _run_job(self, job_id: str, req: ExportVideoRequest) -> None:
        from app.api.routes_tts import run_synthesis_pipeline

        try:
            self._update(job_id, status="running", progress=5, stage_label="Đang tổng hợp giọng đọc & timestamps...")

            intro_ms = 2400 if req.include_intro else 0
            transition_ms = 1800 if req.two_pass else 0

            passes_data: list[tuple[str, SynthesizeResponse, bool]] = []

            if req.two_pass:
                # Pass 1: natural normal reading (1.0x, continuous)
                pass1_req = SynthesizeRequest(
                    text=req.text,
                    normalized_text=req.normalized_text,
                    voice=req.voice,
                    rate=1.0,
                    provider=req.provider,
                    final_consonant_mode="off",
                    enhance_stress=req.enhance_stress,
                    chunk_mode=False,
                    custom_chunk_breaks=req.custom_chunk_breaks,
                )
                p1 = await run_synthesis_pipeline(pass1_req)
                passes_data.append(("LƯỢT 1 · NGHE TỰ NHIÊN (1.0x)", p1, False))

                self._update(job_id, progress=12, stage_label="Đang tạo lượt 2 (chậm + tách cụm shadowing)...")
                slow_rate = min(0.8, req.rate) if req.rate < 0.8 else 0.8
                pass2_req = SynthesizeRequest(
                    text=req.text,
                    normalized_text=req.normalized_text,
                    voice=req.voice,
                    rate=slow_rate,
                    provider=req.provider,
                    final_consonant_mode=req.final_consonant_mode,
                    enhance_stress=req.enhance_stress,
                    chunk_mode=True,
                    chunk_pause_ms=max(req.chunk_pause_ms, 500),
                    custom_chunk_breaks=req.custom_chunk_breaks,
                )
                p2 = await run_synthesis_pipeline(pass2_req)
                passes_data.append((f"LƯỢT 2 · SHADOWING TÁCH CỤM ({slow_rate:.2f}x)", p2, True))
            else:
                single_req = SynthesizeRequest(
                    text=req.text,
                    normalized_text=req.normalized_text,
                    voice=req.voice,
                    rate=req.rate,
                    provider=req.provider,
                    final_consonant_mode=req.final_consonant_mode,
                    enhance_stress=req.enhance_stress,
                    chunk_mode=req.chunk_mode,
                    chunk_pause_ms=req.chunk_pause_ms,
                    custom_chunk_breaks=req.custom_chunk_breaks,
                )
                p1 = await run_synthesis_pipeline(single_req)
                label = (
                    f"SHADOWING TÁCH CỤM · {req.rate:.2f}x"
                    if req.chunk_mode
                    else f"LUYỆN NÓI SHADOWING · {req.rate:.2f}x"
                )
                passes_data.append((label, p1, req.show_chunks or req.chunk_mode))

            self._update(job_id, progress=18, stage_label="Đang ghép âm thanh chuẩn mẫu...")

            # Stitch full video audio track in exact PCM
            pcm_parts: list[bytes] = []
            cursor_ms = 0
            if intro_ms > 0:
                pcm_parts.append(make_silence_pcm(intro_ms, SAMPLE_RATE))
                cursor_ms += intro_ms

            pass_spans: list[tuple[str, int, int, SynthesizeResponse, bool]] = []
            for p_idx, (label, synth, show_ch) in enumerate(passes_data):
                if p_idx > 0 and transition_ms > 0:
                    pcm_parts.append(make_silence_pcm(transition_ms, SAMPLE_RATE))
                    cursor_ms += transition_ms
                audio_file = AUDIO_DIR / f"{synth.audio_key}.mp3"
                seg_pcm = await asyncio.to_thread(decode_to_pcm, audio_file, SAMPLE_RATE)
                seg_dur_ms = round((len(seg_pcm) // 2) * 1000 / SAMPLE_RATE)
                pcm_parts.append(seg_pcm)
                pass_spans.append((label, cursor_ms, cursor_ms + seg_dur_ms, synth, show_ch))
                cursor_ms += seg_dur_ms

            # Add brief 600ms outro pad
            pcm_parts.append(make_silence_pcm(600, SAMPLE_RATE))
            total_ms = cursor_ms + 600

            with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
                master_audio_path = Path(tf.name)

            try:
                await asyncio.to_thread(encode_pcm_to_mp3, b"".join(pcm_parts), master_audio_path, SAMPLE_RATE, "192k")

                out_filename = f"shadowspeak_{job_id}.mp4"
                out_mp4_path = EXPORT_DIR / out_filename

                await asyncio.to_thread(
                    self._render_video_sync,
                    job_id,
                    req,
                    pass_spans,
                    intro_ms,
                    transition_ms,
                    total_ms,
                    master_audio_path,
                    out_mp4_path,
                )
            finally:
                master_audio_path.unlink(missing_ok=True)

            self._update(
                job_id,
                status="completed",
                progress=100,
                stage_label="Hoàn tất! Video đã sẵn sàng tải xuống.",
                download_url=f"/api/export-video/{job_id}/download",
                filename=out_filename,
            )
        except Exception as exc:
            logger.exception("Video export failed for job %s", job_id)
            self._update(
                job_id,
                status="failed",
                stage_label="Xuất video thất bại.",
                error=str(exc),
            )

    def _render_video_sync(
        self,
        job_id: str,
        req: ExportVideoRequest,
        pass_spans: list[tuple[str, int, int, SynthesizeResponse, bool]],
        intro_ms: int,
        transition_ms: int,
        total_ms: int,
        master_audio_path: Path,
        out_mp4_path: Path,
    ) -> None:
        fps = 30
        is_portrait = req.aspect_ratio == "9:16"
        if req.quality == "720p":
            width, height = (720, 1280) if is_portrait else (1280, 720)
            scale = 1280 / 1920
        else:
            width, height = (1080, 1920) if is_portrait else (1920, 1080)
            scale = 1.0
        palette = THEMES[req.theme]
        fc_colors = FC_COLORS_LIGHT if req.theme == "clean_light" else FC_COLORS_DARK
        bg_override = _parse_hex_color(req.bg_color)

        reg_font_path, bold_font_path = _resolve_font_paths()
        word_size = max(24, round((48 if is_portrait else 54) * scale))
        ipa_size = max(14, round((22 if is_portrait else 24) * scale))
        badge_size = max(13, round(20 * scale))
        title_size = max(18, round((28 if is_portrait else 32) * scale))
        pill_size = max(14, round(22 * scale))
        card_big_size = max(32, round((50 if is_portrait else 64) * scale))
        card_sub_size = max(18, round((26 if is_portrait else 30) * scale))

        word_font = _load_font(reg_font_path, word_size)
        word_bold_font = _load_font(bold_font_path, word_size)
        ipa_font = _load_font(reg_font_path, ipa_size)
        badge_font = _load_font(bold_font_path, badge_size)
        title_font = _load_font(bold_font_path, title_size)
        pill_font = _load_font(bold_font_path, pill_size)
        card_big_font = _load_font(bold_font_path, card_big_size)
        card_sub_font = _load_font(reg_font_path, card_sub_size)

        header_h = round((120 if is_portrait else 104) * scale)
        margin_x = round((72 if is_portrait else 120) * scale)
        line_step = (word_size + ipa_size + round(46 * scale)) if req.show_ipa else (word_size + round(44 * scale))
        para_gap = round(42 * scale)
        focus_y = int(height * 0.36)

        base_canvas = _build_base_canvas(
            width=width,
            height=height,
            palette=palette,
            bg_color_override=bg_override,
            bg_image_id=req.bg_image_id,
            bg_preset=req.bg_preset,
            logo_image_id=req.logo_image_id,
            title=req.title or "ShadowSpeak",
            header_h=header_h,
            title_font=title_font,
        )

        # Pre-layout every pass once
        timelines: list[PassTimeline] = []
        for label, s_ms, e_ms, synth, show_ch in pass_spans:
            lines, w_to_y = _layout_words(
                words=synth.words,
                canvas_w=width,
                margin_x=margin_x,
                word_font=word_font,
                word_bold_font=word_bold_font,
                ipa_font=ipa_font,
                badge_font=badge_font,
                show_ipa=req.show_ipa,
                show_fc=req.show_final_consonants,
                show_chunks=show_ch,
                chunk_style=req.chunk_display_style,
                line_step=line_step,
                para_gap=para_gap,
            )
            timelines.append(
                PassTimeline(
                    label=label,
                    pill_w=int(pill_font.getlength(label)) + 34,
                    start_ms=s_ms,
                    end_ms=e_ms,
                    words=synth.words,
                    lines=lines,
                    word_to_line_y=w_to_y,
                    show_chunks=show_ch,
                )
            )

        # Pre-render static intro and pass-2 transition frames
        intro_frame_bytes = (
            _render_card_frame(
                base_canvas,
                width,
                height,
                palette,
                req.title[:36] or "ShadowSpeak",
                f"Luyện Shadowing Tiếng Anh · {req.rate:.2f}x"
                + (" · 2 Lượt" if req.two_pass else ""),
                card_big_font,
                card_sub_font,
            )
            if intro_ms > 0
            else b""
        )
        transition_frame_bytes = (
            _render_card_frame(
                base_canvas,
                width,
                height,
                palette,
                "LƯỢT 2 · SHADOWING",
                "Đọc chậm tách cụm · Hãy đọc to theo sau mỗi cụm!",
                card_big_font,
                card_sub_font,
            )
            if req.two_pass
            else b""
        )

        total_frames = max(1, round(total_ms * fps / 1000))
        ffmpeg = resolve_ffmpeg()
        out_mp4_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_mp4 = out_mp4_path.with_suffix(".tmp.mp4")

        cmd = [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-vcodec",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            f"{width}x{height}",
            "-r",
            str(fps),
            "-i",
            "pipe:0",
            "-i",
            str(master_audio_path),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-threads",
            "1",
            "-x264-params",
            "rc-lookahead=10:sync-lookahead=0:ref=1",
            "-crf",
            "21",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-shortest",
            str(tmp_mp4),
        ]

        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.stdin is not None

        smooth_scroll_y = 0.0
        last_timeline_idx = -1
        cached_body_img: Image.Image | None = None
        cached_body_key: tuple[int, int, int] | None = None
        cached_prog_w = -1
        cached_frame_bytes = b""
        reused_frames = 0
        bar_h = 8
        view_top = header_h + 24
        view_bottom = height - 48
        pill_fill_text = (255, 255, 255) if req.theme != "youtube_bold" else (9, 9, 11)

        try:
            for f_idx in range(total_frames):
                t_ms = round(f_idx * 1000 / fps)

                if f_idx % 30 == 0 or f_idx == total_frames - 1:
                    pct = 20 + int((f_idx / total_frames) * 76)
                    self._update(
                        job_id,
                        progress=min(96, pct),
                        stage_label=f"Đang render khung hình {f_idx + 1}/{total_frames} ({pct}%)...",
                    )

                # Intro card window
                if intro_ms > 0 and t_ms < intro_ms:
                    proc.stdin.write(intro_frame_bytes)
                    reused_frames += 1
                    continue

                # Determine active timeline or transition card
                active_tl: PassTimeline | None = None
                active_tl_idx = -1
                for idx_t, tl in enumerate(timelines):
                    if tl.start_ms <= t_ms <= tl.end_ms:
                        active_tl = tl
                        active_tl_idx = idx_t
                        break
                if active_tl is None:
                    # Check if in transition between pass 1 and pass 2
                    if len(timelines) == 2 and timelines[0].end_ms < t_ms < timelines[1].start_ms:
                        proc.stdin.write(transition_frame_bytes)
                        reused_frames += 1
                        continue
                    # Outro hold on final timeline
                    active_tl = timelines[-1]
                    active_tl_idx = len(timelines) - 1

                if active_tl_idx != last_timeline_idx:
                    smooth_scroll_y = 0.0
                    last_timeline_idx = active_tl_idx

                rel_ms = max(0, t_ms - active_tl.start_ms)
                active_w_idx = _find_word_idx(active_tl.words, rel_ms)
                if active_w_idx >= 0:
                    target_line_y = float(active_tl.word_to_line_y.get(active_w_idx, 0))
                    if abs(target_line_y - smooth_scroll_y) < 0.6:
                        smooth_scroll_y = target_line_y
                    else:
                        smooth_scroll_y += (target_line_y - smooth_scroll_y) * 0.22

                scroll_y_int = round(smooth_scroll_y)
                prog_w = int(width * (f_idx / max(1, total_frames - 1)))
                body_key = (active_tl_idx, active_w_idx, scroll_y_int)

                if body_key == cached_body_key and cached_body_img is not None:
                    reused_frames += 1
                    if prog_w != cached_prog_w:
                        pdraw = ImageDraw.Draw(cached_body_img)
                        pdraw.rectangle([(0, height - bar_h), (width, height)], fill=palette.header_bg[:3])
                        pdraw.rectangle([(0, height - bar_h), (prog_w, height)], fill=palette.accent)
                        cached_prog_w = prog_w
                        cached_frame_bytes = cached_body_img.tobytes()
                    proc.stdin.write(cached_frame_bytes)
                    continue

                frame = base_canvas.copy()
                draw = ImageDraw.Draw(frame)

                # Pass mode pill in top-right of header (pre-measured width)
                px1 = width - 48 - active_tl.pill_w
                py1 = (header_h - 40) // 2
                draw.rounded_rectangle(
                    [(px1, py1), (px1 + active_tl.pill_w, py1 + 40)],
                    radius=20,
                    fill=palette.accent,
                )
                draw.text((px1 + 17, py1 + 7), active_tl.label, font=pill_font, fill=pill_fill_text)

                # Draw visible teleprompter lines
                for line in active_tl.lines:
                    screen_y = focus_y + line.y - scroll_y_int
                    if screen_y + line.height < view_top or screen_y > view_bottom:
                        continue

                    for lw in line.words:
                        w = lw.word
                        is_active = w.index == active_w_idx
                        is_past = active_w_idx >= 0 and w.index < active_w_idx

                        if lw.slash_before:
                            draw.text(
                                (lw.x - 28, screen_y + 4),
                                "/",
                                font=word_bold_font,
                                fill=palette.accent,
                            )

                        # Chunk tint background pill
                        if active_tl.show_chunks and req.chunk_display_style == "tint" and not is_active:
                            tint = palette.chunk_tint_a if (w.chunk_index % 2 == 0) else palette.chunk_tint_b
                            draw.rounded_rectangle(
                                [(lw.x - 6, screen_y - 4), (lw.x + lw.width + 4, screen_y + word_size + 12)],
                                radius=10,
                                fill=tint,
                            )

                        # Active highlight pill
                        if is_active:
                            draw.rounded_rectangle(
                                [(lw.x - 8, screen_y - 6), (lw.x + lw.width + 4, screen_y + word_size + 14)],
                                radius=14,
                                fill=palette.highlight_bg,
                            )

                        # Choose base text color & weight
                        use_bold = False
                        if is_active:
                            base_col = palette.highlight_text
                            use_font = word_bold_font
                            use_bold = True
                        elif is_past:
                            base_col = palette.text_past
                            use_font = word_font
                        elif req.show_sentence_stress and not w.is_content_word:
                            base_col = palette.text_func_upcoming
                            use_font = word_font
                        else:
                            base_col = palette.text_upcoming
                            use_bold = req.show_sentence_stress and w.is_content_word
                            use_font = word_bold_font if use_bold else word_font

                        # Draw word with optional final-consonant colored tail (pre-measured offsets)
                        fc = w.final_consonant if req.show_final_consonants else None
                        if fc and not is_past:
                            cx = lw.x + 2
                            if lw.pre_text:
                                draw.text((cx, screen_y), lw.pre_text, font=use_font, fill=base_col)
                                cx += lw.pre_w_bold if use_bold else lw.pre_w_reg
                            tail_col = (
                                (255, 241, 118)
                                if (is_active and req.theme != "youtube_bold")
                                else (fc_colors[fc.category] if not is_active else palette.highlight_text)
                            )
                            draw.text((cx, screen_y), lw.tail_text, font=word_bold_font, fill=tail_col)
                            cx += lw.tail_w_bold
                            if lw.post_text:
                                draw.text((cx, screen_y), lw.post_text, font=use_font, fill=base_col)
                        else:
                            draw.text((lw.x + 2, screen_y), w.display, font=use_font, fill=base_col)

                        # Tiny -s / -ed suffix badge (pre-measured width)
                        if fc and fc.suffix_ipa and not is_past:
                            bx = lw.x + lw.text_width + 6
                            by = screen_y - 2
                            badge_bg = palette.accent if is_active else fc_colors[fc.category]
                            badge_fg = (9, 9, 11) if not is_active else (255, 255, 255)
                            draw.rounded_rectangle([(bx, by), (bx + lw.badge_w, by + 26)], radius=6, fill=badge_bg)
                            draw.text((bx + 5, by + 1), fc.suffix_ipa, font=badge_font, fill=badge_fg)

                        # Ruby IPA beneath word
                        if req.show_ipa and w.ipa:
                            ipa_col = palette.ipa_active if is_active else (palette.text_past if is_past else palette.ipa_color)
                            draw.text(
                                (lw.x + 2, screen_y + word_size + 16),
                                w.ipa,
                                font=ipa_font,
                                fill=ipa_col,
                            )

                # Bottom progress bar
                draw.rectangle([(0, height - bar_h), (width, height)], fill=palette.header_bg[:3])
                draw.rectangle([(0, height - bar_h), (prog_w, height)], fill=palette.accent)

                cached_body_img = frame
                cached_body_key = body_key
                cached_prog_w = prog_w
                cached_frame_bytes = frame.tobytes()
                proc.stdin.write(cached_frame_bytes)
                if f_idx % 150 == 149:
                    gc.collect()

            logger.info(
                "Video job %s rendered %d frames (%d reused via frame cache, %.1f%%).",
                job_id,
                total_frames,
                reused_frames,
                (reused_frames * 100.0 / max(1, total_frames)),
            )

            proc.stdin.close()
            self._update(job_id, progress=98, stage_label="Đang hoàn thiện file MP4 (H.264 + AAC)...")
            stderr_bytes = proc.stderr.read() if proc.stderr else b""
            ret = proc.wait()
            if ret != 0:
                err_txt = stderr_bytes.decode("utf-8", errors="replace").strip()
                raise RuntimeError(f"FFmpeg xuất MP4 thất bại: {err_txt}")
            tmp_mp4.replace(out_mp4_path)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
            tmp_mp4.unlink(missing_ok=True)
            raise


export_manager = VideoExportManager()
