import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Download,
  FileAudio,
  FileText,
  Film,
  ImagePlus,
  Loader2,
  Upload,
  X,
} from 'lucide-react'
import {
  apiUrl,
  downloadSubtitles,
  getExportVideoStatus,
  startExportVideo,
  uploadVideoAsset,
} from '../api/client'
import { BACKGROUND_PRESETS } from '../data/backgrounds'
import { useModalDismiss } from '../hooks/useModalDismiss'
import type {
  AspectRatio,
  ChunkDisplayStyle,
  ExportJobStatus,
  FinalConsonantMode,
  SynthesizeResponse,
  VideoBgPreset,
  VideoQuality,
  VideoTheme,
} from '../types'

interface ExportVideoModalProps {
  result: SynthesizeResponse
  editedNormalized: string
  customChunkBreaks: number[] | null
  finalConsonantMode: FinalConsonantMode
  enhanceStress: boolean
  chunkMode: boolean
  chunkPauseMs: number
  chunkDisplayStyle: ChunkDisplayStyle
  showIpa: boolean
  showFinalConsonants: boolean
  showSentenceStress: boolean
  defaultBgPreset?: VideoBgPreset | null
  onClose: () => void
}

const THEMES: { value: VideoTheme; label: string; swatch: string }[] = [
  { value: 'midnight', label: 'Midnight Dark', swatch: 'bg-[#0B0F19] border-indigo-500' },
  { value: 'warm_studio', label: 'Warm Studio', swatch: 'bg-[#17120E] border-amber-500' },
  { value: 'clean_light', label: 'Clean Light', swatch: 'bg-[#F8FAFC] border-slate-400' },
  { value: 'youtube_bold', label: 'YouTube Bold', swatch: 'bg-[#09090B] border-yellow-400' },
]

export function ExportVideoModal({
  result,
  editedNormalized,
  customChunkBreaks,
  finalConsonantMode,
  enhanceStress,
  chunkMode,
  chunkPauseMs,
  chunkDisplayStyle,
  showIpa,
  showFinalConsonants,
  showSentenceStress,
  defaultBgPreset = null,
  onClose,
}: ExportVideoModalProps) {
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9')
  const [quality, setQuality] = useState<VideoQuality>('720p')
  const [theme, setTheme] = useState<VideoTheme>('midnight')
  const [title, setTitle] = useState('ShadowSpeak · Luyện Nói Tiếng Anh')
  const [bgPreset, setBgPreset] = useState<VideoBgPreset | null>(defaultBgPreset)
  const [useCustomColor, setUseCustomColor] = useState(false)
  const [bgColor, setBgColor] = useState('#0B0F19')
  const [bgImageId, setBgImageId] = useState<string | null>(null)
  const [bgImageName, setBgImageName] = useState<string | null>(null)
  const [logoImageId, setLogoImageId] = useState<string | null>(null)
  const [logoImageName, setLogoImageName] = useState<string | null>(null)

  const [includeIntro, setIncludeIntro] = useState(true)
  const [twoPass, setTwoPass] = useState(false)
  const [optIpa, setOptIpa] = useState(showIpa)
  const [optFc, setOptFc] = useState(showFinalConsonants)
  const [optChunks, setOptChunks] = useState(chunkMode)
  const [optStress, setOptStress] = useState(showSentenceStress)

  const [uploading, setUploading] = useState<'bg' | 'logo' | null>(null)
  const [job, setJob] = useState<ExportJobStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [subBusy, setSubBusy] = useState<string | null>(null)

  const jobId = job?.job_id ?? null
  const jobStatus = job?.status ?? null
  const isExporting = jobStatus === 'queued' || jobStatus === 'running'

  useModalDismiss(!isExporting, onClose)

  useEffect(() => {
    if (!jobId || (jobStatus !== 'queued' && jobStatus !== 'running')) return
    let active = true
    let failCount = 0

    const timer = window.setInterval(async () => {
      try {
        const next = await getExportVideoStatus(jobId)
        if (!active) return
        failCount = 0
        setJob(next)
        if (next.status === 'failed' && next.error) {
          setError(next.error)
        }
      } catch (err) {
        if (!active) return
        failCount += 1
        setError(err instanceof Error ? err.message : 'Không thể kiểm tra tiến trình xuất video.')
        if (failCount >= 3) {
          window.clearInterval(timer)
          setJob((prev) =>
            prev ? { ...prev, status: 'failed', stage_label: 'Mất kết nối kiểm tra tiến trình' } : prev,
          )
        }
      }
    }, 900)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [jobId, jobStatus])

  const handleUpload = async (kind: 'bg' | 'logo', file: File | undefined) => {
    if (!file) return
    setError(null)
    setUploading(kind)
    try {
      const res = await uploadVideoAsset(file)
      if (kind === 'bg') {
        setBgImageId(res.asset_id)
        setBgImageName(res.filename)
        setBgPreset(null)
      } else {
        setLogoImageId(res.asset_id)
        setLogoImageName(res.filename)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tải ảnh lên thất bại.')
    } finally {
      setUploading(null)
    }
  }

  const handleStartExport = async () => {
    setError(null)
    try {
      const started = await startExportVideo({
        text: result.original_text,
        normalized_text: editedNormalized.trim() || result.normalized_text,
        voice: result.voice,
        rate: result.rate,
        provider: result.provider,
        final_consonant_mode: finalConsonantMode,
        enhance_stress: enhanceStress,
        chunk_mode: optChunks,
        chunk_pause_ms: chunkPauseMs,
        custom_chunk_breaks: customChunkBreaks,
        aspect_ratio: aspectRatio,
        quality,
        theme,
        bg_color: useCustomColor ? bgColor : null,
        bg_preset: bgImageId || useCustomColor ? null : bgPreset,
        bg_image_id: bgImageId,
        logo_image_id: logoImageId,
        title: title.trim() || 'ShadowSpeak',
        include_intro: includeIntro,
        two_pass: twoPass,
        show_ipa: optIpa,
        show_final_consonants: optFc,
        show_chunks: optChunks,
        chunk_display_style: chunkDisplayStyle,
        show_sentence_stress: optStress,
      })
      setJob(started)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể bắt đầu xuất video.')
    }
  }

  const handleDownloadSubtitle = async (fmt: 'srt' | 'vtt', mode: 'sentence' | 'chunk') => {
    const key = `${fmt}-${mode}`
    setSubBusy(key)
    setError(null)
    try {
      await downloadSubtitles({
        format: fmt,
        mode,
        sentences: result.sentences,
        chunks: result.chunks,
        title: title.trim() || 'shadowspeak',
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xuất phụ đề thất bại.')
    } finally {
      setSubBusy(null)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xuất Video YouTube, Phụ đề & MP3"
      onClick={(e) => {
        if (!isExporting && e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#121826]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Film className="h-5 w-5 text-indigo-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Xuất Video YouTube, Phụ đề &amp; MP3
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                MP4 30fps · H.264 + AAC · Đồng bộ chính xác từng khung hình
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ xuất video"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Aspect Ratio & Theme */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-semibold text-slate-700 dark:text-slate-200">
                Tỉ lệ khung hình
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['16:9', 'YouTube 16:9', quality === '720p' ? '1280×720' : '1920×1080'],
                    ['9:16', 'Shorts 9:16', quality === '720p' ? '720×1280' : '1080×1920'],
                  ] as [AspectRatio, string, string][]
                ).map(([val, lbl, res]) => (
                  <button
                    key={val}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setAspectRatio(val)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      aspectRatio === val
                        ? 'border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="font-semibold">{lbl}</div>
                    <div
                      className={`font-mono text-[11px] ${
                        aspectRatio === val
                          ? 'text-indigo-800/90 dark:text-indigo-200/85'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {res}
                    </div>
                  </button>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Độ phân giải:</span>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                  {(
                    [
                      ['720p', '720p Nhanh (khuyên dùng)'],
                      ['1080p', '1080p Full HD'],
                    ] as [VideoQuality, string][]
                  ).map(([q, label]) => (
                    <button
                      key={q}
                      type="button"
                      disabled={isExporting}
                      onClick={() => setQuality(q)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                        quality === q
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-semibold text-slate-700 dark:text-slate-200">
                Giao diện (Theme)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {THEMES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    disabled={isExporting}
                    onClick={() => setTheme(t.value)}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition ${
                      theme === t.value
                        ? 'border-indigo-500 bg-indigo-500/15 font-semibold text-indigo-700 dark:text-indigo-200'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${t.swatch}`} />
                    <span className="truncate">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Title + Background & Logo Upload */}
          <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#0B0F19]/60">
            <div>
              <label
                htmlFor="video-title"
                className="mb-1 block font-semibold text-slate-700 dark:text-slate-200"
              >
                Tiêu đề hiển thị trên video
              </label>
              <input
                id="video-title"
                type="text"
                value={title}
                disabled={isExporting}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#121826] dark:text-slate-100"
              />
            </div>

            <div>
              <p className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">
                Hình nền dịu dàng có sẵn
              </p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {BACKGROUND_PRESETS.map((preset) => {
                  const presetVal: VideoBgPreset | null = preset.id === 'none' ? null : preset.id
                  const active = !bgImageId && !useCustomColor && bgPreset === presetVal
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() => {
                        setBgPreset(presetVal)
                        if (presetVal) {
                          setBgImageId(null)
                          setBgImageName(null)
                          setUseCustomColor(false)
                        }
                      }}
                      className={`group overflow-hidden rounded-lg border text-left transition ${
                        active
                          ? 'border-indigo-500 ring-2 ring-indigo-500/35'
                          : 'border-slate-200 hover:border-indigo-400/70 dark:border-slate-700'
                      }`}
                    >
                      <div className={`h-9 w-full bg-gradient-to-br ${preset.swatchGradient}`}>
                        {preset.imageUrl && (
                          <img
                            src={preset.imageUrl}
                            alt={preset.label}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <div className="truncate bg-white px-1.5 py-1 text-[10px] font-medium text-slate-700 dark:bg-[#121826] dark:text-slate-200">
                        {preset.label}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {uploading === 'bg' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5 text-indigo-500" />
                )}
                <span>{bgImageName ? `Ảnh nền: ${bgImageName}` : 'Tải ảnh nền'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleUpload('bg', e.target.files?.[0])}
                />
              </label>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {uploading === 'logo' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5 text-indigo-500" />
                )}
                <span>{logoImageName ? `Logo: ${logoImageName}` : 'Tải logo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleUpload('logo', e.target.files?.[0])}
                />
              </label>

              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={useCustomColor}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setUseCustomColor(checked)
                    if (checked) setBgPreset(null)
                  }}
                  className="accent-indigo-500"
                />
                <span>Màu nền riêng:</span>
                <input
                  type="color"
                  value={bgColor}
                  disabled={!useCustomColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border border-slate-300 bg-transparent disabled:opacity-40"
                />
              </label>
            </div>
          </div>

          {/* Content & Shadowing Pass Options */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[
              {
                checked: twoPass,
                onChange: setTwoPass,
                label: 'Lặp 2 lượt (Tự nhiên 1.0x → Chậm tách chunk)',
              },
              {
                checked: includeIntro,
                onChange: setIncludeIntro,
                label: 'Thêm Intro ngắn mở đầu (2.4 giây)',
              },
              {
                checked: optIpa,
                onChange: setOptIpa,
                label: 'Hiển thị phiên âm IPA dưới mỗi từ',
              },
              {
                checked: optFc,
                onChange: setOptFc,
                label: 'Tô màu âm cuối & nhãn đuôi -s/-ed',
              },
              {
                checked: optChunks,
                onChange: setOptChunks,
                label: 'Hiển thị tách cụm (Chunk) & ngắt nghỉ',
              },
              {
                checked: optStress,
                onChange: setOptStress,
                label: 'Nhấn trọng âm câu (Content vs Function)',
              },
            ].map((opt, idx) => (
              <label
                key={idx}
                className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200/80 px-3 py-2 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
              >
                <input
                  type="checkbox"
                  checked={opt.checked}
                  disabled={isExporting}
                  onChange={(e) => opt.onChange(e.target.checked)}
                  className="h-3.5 w-3.5 accent-indigo-500"
                />
                <span className="text-slate-700 dark:text-slate-200">{opt.label}</span>
              </label>
            ))}
          </div>

          {/* Render Progress & Download */}
          {job && (
            <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3.5">
              <div className="mb-1.5 flex items-center justify-between font-medium">
                <span className="flex items-center gap-1.5 text-indigo-800 dark:text-indigo-200">
                  {job.status === 'completed' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : job.status === 'failed' ? (
                    <X className="h-4 w-4 text-rose-500" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                  )}
                  <span>{job.stage_label}</span>
                </span>
                <span className="font-mono text-indigo-700 dark:text-indigo-300">
                  {job.progress}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-indigo-500/20">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    job.status === 'completed'
                      ? 'bg-emerald-500'
                      : job.status === 'failed'
                        ? 'bg-rose-500'
                        : 'bg-indigo-500'
                  }`}
                  style={{ width: `${job.progress}%` }}
                />
              </div>

              {job.status === 'completed' && job.download_url && (
                <a
                  href={apiUrl(job.download_url)}
                  download={job.filename ?? 'shadowspeak.mp4'}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white shadow-sm hover:bg-emerald-500"
                >
                  <Download className="h-4 w-4" />
                  <span>Tải xuống video MP4</span>
                </a>
              )}
            </div>
          )}

          {/* Subtitles (.srt / .vtt) & Standalone MP3 Downloads */}
          <div className="rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
            <p className="mb-2.5 font-semibold text-slate-800 dark:text-slate-200">
              Xuất nhanh phụ đề &amp; âm thanh MP3
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={subBusy !== null}
                onClick={() => void handleDownloadSubtitle('srt', 'sentence')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5 text-indigo-500" />
                <span>.SRT theo câu</span>
              </button>
              <button
                type="button"
                disabled={subBusy !== null}
                onClick={() => void handleDownloadSubtitle('srt', 'chunk')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5 text-sky-500" />
                <span>.SRT theo chunk</span>
              </button>
              <button
                type="button"
                disabled={subBusy !== null}
                onClick={() => void handleDownloadSubtitle('vtt', 'sentence')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5 text-indigo-500" />
                <span>.VTT theo câu</span>
              </button>
              <button
                type="button"
                disabled={subBusy !== null}
                onClick={() => void handleDownloadSubtitle('vtt', 'chunk')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileText className="h-3.5 w-3.5 text-sky-500" />
                <span>.VTT theo chunk</span>
              </button>
              <a
                href={apiUrl(`/api/export-mp3/${result.audio_key}`)}
                download={`shadowspeak_${result.audio_key.slice(0, 8)}.mp3`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                <FileAudio className="h-3.5 w-3.5" />
                <span>Tải file .MP3</span>
              </a>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleStartExport()}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isExporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Đang render video ({job?.progress ?? 0}%)...</span>
              </>
            ) : (
              <>
                <Film className="h-4 w-4" />
                <span>Bắt đầu xuất MP4</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
