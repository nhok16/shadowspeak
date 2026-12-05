# ShadowSpeak — Công Cụ Luyện Nói & Shadowing Tiếng Anh Cho Người Việt

**ShadowSpeak** là ứng dụng web luyện nói/shadowing tiếng Anh được thiết kế riêng cho người Việt (giao diện tiếng Việt, nội dung luyện tiếng Anh): tạo giọng đọc neural tự nhiên miễn phí, đồng bộ từng từ chuẩn xác bằng `WordBoundary`, hiển thị teleprompter cuộn mượt, phân tích IPA + trọng âm + luyện âm cuối chuyên sâu, tách cụm tư duy (thought groups), và xuất video MP4 chuẩn YouTube (16:9 & Shorts 9:16).

---

## Tính năng nổi bật

1. **Chuẩn hoá văn bản & xem/sửa trước khi đọc**: Tự động chuyển số (`15`, `2025`), tiền tệ (`$5`, `$12.50`), phần trăm (`50%`), giờ (`7:30am`), số thứ tự (`1st`), viết tắt (`Dr.`, `U.S.`, `e.g.`), ký hiệu (`&`) sang chữ đọc kèm ánh xạ `từ gốc ↔ từ chuẩn hoá` để highlight khớp chính xác cả cụm.
2. **6 giọng Neural US/UK (nam & nữ) có nghe thử**: Dùng `edge-tts` miễn phí qua lớp trừu tượng `TTSProvider` (sẵn sàng cắm Azure Speech, OpenAI TTS hoặc ElevenLabs; có fallback forced alignment bằng `faster-whisper`).
3. **Tốc độ đọc tự nhiên không méo giọng**: Slider `0.50x – 1.50x` (bước `0.05`) + preset `0.6x Mới tập` / `0.8x Shadowing` / `1.0x Tự nhiên`, đổi tốc độ ngay khi đang nghe qua tham số `rate` của TTS mà vẫn giữ nguyên vị trí từ đang đọc.
4. **Teleprompter cuộn mượt đồng bộ `requestAnimationFrame`**: Dòng đang đọc luôn giữ ở ~1/3 chiều cao màn hình, làm mờ từ đã đọc, bấm vào từ để nhảy tới đúng vị trí, lặp câu hiện tại, tuỳ chỉnh cỡ chữ, khoảng cách dòng, chế độ Tối (mặc định) / Sáng.
5. **IPA, Trọng âm từ/câu & Dịch tiếng Việt**:
   - Phiên âm IPA chuẩn từ CMUdict + fallback `g2p-en` có dấu trọng âm `ˈ ˌ` đặt đúng đầu âm tiết (hỗ trợ dạng ruby dưới từng từ hoặc dòng riêng dưới mỗi câu).
   - In đậm âm tiết nhấn trong chữ tiếng Anh; nhấn trọng âm câu (đậm content words, mờ function words bằng `spaCy`) kèm chế độ **Tăng cường trọng âm** trên audio.
   - Tuỳ chọn bật/tắt bản dịch tiếng Việt theo từng câu (có cache SQLite).
6. **Chế độ luyện âm cuối cho người Việt**:
   - Tô màu 18 âm cuối theo 4 nhóm màu (`/t d k p b ɡ/`, `/s z ʃ tʃ dʒ/`, `/θ ð f v/`, `/m n ŋ l/`), gắn nhãn phát âm đuôi `-ed` (`/t/ /d/ /ɪd/`) và `-s/-es` (`/s/ /z/ /ɪz/`), gạch chân cụm phụ âm cuối (`/kt/`, `/sks/`, `/ndz/`...).
   - Chế độ **Đọc rõ âm cuối** 3 cấp (*Nhẹ / Vừa / Mạnh*) giúp giọng neural nhả rõ phụ âm bật cuối từ.
   - Nút **Nghe riêng từ** (đọc chậm `0.65x`, tách rõ + mẹo đặt lưỡi/môi tiếng Việt) và bảng tổng hợp **Từ có âm cuối cần chú ý** cuối bài.
7. **Chế độ đọc tách cụm (Thought Groups / Chunking)**:
   - Tự động chia câu thành cụm 3–6 từ bằng `spaCy`, chèn khoảng ngắt chỉnh được `200–1000ms` chính xác theo mẫu PCM.
   - Hiển thị bằng dấu `/` hoặc màu nền xen kẽ; cho phép chỉnh sửa chia cụm thủ công.
   - Chế độ **Nghe từng chunk**: dừng sau mỗi cụm chờ bạn đọc lại (tự đếm ngược `1.5×` thời lượng cụm hoặc chờ bấm `Space`).
8. **Xuất Video cho YouTube, Phụ đề & MP3**:
   - Xuất MP4 **1920×1080 (16:9)** hoặc **1080×1920 (Shorts 9:16)**, 30fps, H.264 + AAC bằng Pillow + FFmpeg kèm thanh tiến trình realtime.
   - Hỗ trợ 4 theme, màu nền/ảnh nền upload, tiêu đề/logo, intro ngắn, và chế độ **Lặp 2 lượt** (lượt 1 đọc tự nhiên 1.0x → lượt 2 đọc chậm tách cụm shadowing).
   - Xuất kèm `.srt` / `.vtt` (theo câu hoặc theo chunk) và tải riêng `.mp3`.
9. **Lưu bài SQLite, Cache theo Hash & Phím tắt**:
   - Lưu/mở lại/đổi tên/xoá bài luyện trong SQLite; cache audio theo SHA-256 `(văn bản + giọng + toàn bộ cài đặt)`.

---

## Phím tắt

| Phím | Chức năng |
|---|---|
| `Space` | Phát / Tạm dừng (hoặc chuyển cụm tiếp khi đang chờ shadowing) |
| `←` / `→` | Lùi / Tới 1 câu |
| `↑` / `↓` | Tăng / Giảm tốc độ đọc (`±0.05x`) |
| `R` | Đọc lại câu hiện tại |
| `I` | Bật / Tắt phiên âm IPA |
| `C` | Bật / Tắt chế độ tách cụm (Chunk) |
| `?` | Mở bảng tra cứu phím tắt |

---

## Hướng dẫn cài đặt & chạy

### Yêu cầu hệ thống
- **Python 3.11+** (khuyên dùng `uv` hoặc `python3`)
- **Node.js 20+**
- **FFmpeg**: Ứng dụng tự động dùng FFmpeg hệ thống hoặc tự fallback sang binary `imageio-ffmpeg` tích hợp sẵn — không bắt buộc cài FFmpeg thủ công.

### Cách 1: Chạy 1 lệnh (Khuyên dùng)

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

**macOS / Linux:**
```bash
chmod +x start.sh
./start.sh
```

Mở trình duyệt tại: **http://127.0.0.1:5173** (API Swagger tại http://127.0.0.1:8000/docs).

### Cách 2: Chạy bằng Docker Compose
```bash
docker compose up --build
```
Truy cập **http://localhost:5173**.

### Cách 3: Chạy thủ công từng phần
```bash
# Backend
cd backend
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
uv pip install --python .venv/Scripts/python.exe https://github.com/explosion/spacy-models/releases/download/en_core_web_sm-3.8.0/en_core_web_sm-3.8.0-py3-none-any.whl
.venv/Scripts/uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload

# Frontend (terminal khác)
cd frontend
npm install
npm run dev
```

---

## Chạy Unit Tests & Kiểm định đồng bộ 100 từ

```bash
cd backend
.venv/Scripts/pytest.exe -v
```

Bộ test bao gồm:
- `tests/test_normalizer.py`: chuẩn hoá số, tiền tệ, viết tắt và ánh xạ span.
- `tests/test_alignment.py`: ánh xạ `WordBoundary`, contraction, mở rộng nhiều từ, và fallback `faster-whisper`.
- `tests/test_phonetics.py`: ARPAbet → IPA, dấu trọng âm, trích xuất 18 âm cuối, đuôi `-ed`/`-s`, và content/function words.
- `tests/test_chunker.py`: tách thought groups `spaCy` và chỉnh sửa ranh giới chunk thủ công.
- `tests/test_export_and_projects.py`: xuất `.srt`/`.vtt` theo câu/chunk và CRUD dự án SQLite.
- `tests/test_sync_100words.py`: kiểm định tổng hợp thực tế đoạn văn mẫu ~100 từ, xác minh độ lệch đồng bộ audio và highlight **≤ 100ms**.

---

## Cấu trúc dự án

```text
shadowspeak/
├── backend/
│   ├── app/
│   │   ├── api/           # routes_tts.py, routes_export.py, routes_projects.py
│   │   ├── models/        # schemas.py
│   │   ├── services/      # normalizer, tts_base, tts_edge, tts_providers_ext,
│   │   │                  # forced_aligner, phonetics, nlp_analyzer, chunker,
│   │   │                  # audio_utils, translator, subtitles, video_exporter
│   │   ├── config.py
│   │   ├── db.py
│   │   └── main.py
│   ├── tests/
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/           # client.ts
│   │   ├── components/    # Header, InputPanel, SpeedControl, PracticeToolbar,
│   │   │                  # TeleprompterView, WordTokenSpan, ControlBar,
│   │   │                  # FinalConsonantPanel, ChunkEditorModal,
│   │   │                  # ExportVideoModal, ProjectsSidebar, ShortcutsModal
│   │   ├── hooks/         # useAudioSync.ts, useKeyboardShortcuts.ts
│   │   └── types/         # index.ts
│   ├── Dockerfile
│   └── nginx.conf
├── docker-compose.yml
├── start.ps1
├── start.sh
└── README.md
```
