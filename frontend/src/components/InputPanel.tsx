import { memo, useEffect, useRef, useState } from 'react'
import {
  BookMarked,
  CheckCircle2,
  ChevronDown,
  FileText,
  Loader2,
  Square,
  Volume2,
  Wand2,
} from 'lucide-react'
import type { NormalizeResponse, VoiceInfo } from '../types'
import { apiUrl } from '../api/client'
import { DEFAULT_SAMPLE_TEXT, SAMPLE_PASSAGES } from '../data/samplePassages'

const MAX_CHARS = 5000

export const SAMPLE_PASSAGE = DEFAULT_SAMPLE_TEXT

const OUTER_PUNCT_SET = new Set([',', ';', ':', '!', '?', ')', ']', '}', '"', "'", '”', '’', '(', '[', '{', '“', '‘'])

function cleanDiffPair(display: string, normalized: string): [string, string] {
  let d = display
  let n = normalized
  while (d.length > 1 && n.length > 1 && d[0] === n[0] && OUTER_PUNCT_SET.has(d[0])) {
    d = d.slice(1)
    n = n.slice(1)
  }
  while (
    d.length > 1 &&
    n.length > 1 &&
    d[d.length - 1] === n[n.length - 1] &&
    OUTER_PUNCT_SET.has(d[d.length - 1])
  ) {
    d = d.slice(0, -1)
    n = n.slice(0, -1)
  }
  return [d, n]
}

interface InputPanelProps {
  text: string
  onTextChange: (value: string) => void
  voices: VoiceInfo[]
  voicesLoading: boolean
  selectedVoice: string
  onSelectVoice: (voiceId: string) => void
  normPreview: NormalizeResponse | null
  editedNormalized: string
  onEditedNormalizedChange: (value: string) => void
  isNormalizing: boolean
  isSynthesizing: boolean
  onNormalize: () => void
  onSynthesize: () => void
  onPauseMainAudio?: () => void
}

export const InputPanel = memo(function InputPanel({
  text,
  onTextChange,
  voices,
  voicesLoading,
  selectedVoice,
  onSelectVoice,
  normPreview,
  editedNormalized,
  onEditedNormalizedChange,
  isNormalizing,
  isSynthesizing,
  onNormalize,
  onSynthesize,
  onPauseMainAudio,
}: InputPanelProps) {
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [voiceFilter, setVoiceFilter] = useState<'all' | 'female' | 'male'>('all')
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [normExpanded, setNormExpanded] = useState(true)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null)
  const previewReqIdRef = useRef(0)
  const libraryRef = useRef<HTMLDivElement | null>(null)

  const femaleCount = voices.filter((v) => v.gender === 'female').length
  const maleCount = voices.filter((v) => v.gender === 'male').length
  const filteredVoices =
    voiceFilter === 'all' ? voices : voices.filter((v) => v.gender === voiceFilter)

  const charCount = text.length
  const isOverLimit = charCount > MAX_CHARS
  const isEmpty = text.trim().length === 0

  useEffect(() => {
    if (normPreview) setNormExpanded(true)
  }, [normPreview])

  useEffect(() => {
    if (!libraryOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (libraryRef.current && !libraryRef.current.contains(e.target as Node)) {
        setLibraryOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setLibraryOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [libraryOpen])

  useEffect(() => {
    return () => {
      previewReqIdRef.current += 1
      if (previewAudioRef.current) {
        previewAudioRef.current.onended = null
        previewAudioRef.current.onerror = null
        previewAudioRef.current.pause()
      }
    }
  }, [])

  const handlePreviewVoice = async (voice: VoiceInfo) => {
    setPreviewError(null)
    const reqId = ++previewReqIdRef.current

    if (previewingVoice === voice.id) {
      if (previewAudioRef.current) {
        previewAudioRef.current.onended = null
        previewAudioRef.current.onerror = null
        previewAudioRef.current.pause()
      }
      setPreviewingVoice(null)
      return
    }

    onPauseMainAudio?.()
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio()
    }
    const audio = previewAudioRef.current
    audio.onended = null
    audio.onerror = null
    audio.pause()
    audio.src = apiUrl(voice.preview_url)
    setPreviewingVoice(voice.id)

    audio.onended = () => {
      if (previewReqIdRef.current !== reqId) return
      setPreviewingVoice(null)
    }
    audio.onerror = () => {
      if (previewReqIdRef.current !== reqId) return
      setPreviewingVoice(null)
      setPreviewError(`Không thể nghe thử giọng ${voice.name}. Vui lòng kiểm tra kết nối mạng.`)
    }
    try {
      await audio.play()
    } catch (err) {
      if (previewReqIdRef.current !== reqId) return
      if (err instanceof DOMException && err.name === 'AbortError') return
      setPreviewingVoice(null)
      setPreviewError(`Không thể phát bản nghe thử giọng ${voice.name}.`)
    }
  }

  const changedSpans = normPreview?.spans.filter((s) => s.changed) ?? []

  return (
    <aside className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white/92 p-4 shadow-sm backdrop-blur-sm dark:border-slate-800/90 dark:bg-[#121826]/92">
      {/* Passage Input */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="passage-input"
            className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100"
          >
            <FileText className="h-4 w-4 text-indigo-500" />
            <span>Đoạn văn tiếng Anh</span>
          </label>
          <div ref={libraryRef} className="relative">
            <button
              type="button"
              onClick={() => setLibraryOpen((o) => !o)}
              aria-expanded={libraryOpen}
              className="inline-flex items-center gap-1 rounded-md bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-600 transition hover:bg-indigo-500/20 dark:bg-indigo-400/15 dark:text-indigo-300 dark:hover:bg-indigo-400/25"
            >
              <BookMarked className="h-3.5 w-3.5" />
              <span>Thư viện mẫu ({SAMPLE_PASSAGES.length})</span>
              <ChevronDown className={`h-3 w-3 transition-transform ${libraryOpen ? 'rotate-180' : ''}`} />
            </button>

            {libraryOpen && (
              <div className="absolute right-0 z-30 mt-1.5 max-h-80 w-80 max-w-[calc(100vw-2.5rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-[#121826]">
                {SAMPLE_PASSAGES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => {
                      onTextChange(sample.text)
                      setLibraryOpen(false)
                    }}
                    className="flex w-full flex-col rounded-lg px-2.5 py-2 text-left transition hover:bg-indigo-500/10"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs leading-snug font-semibold text-slate-900 dark:text-slate-100">
                        {sample.title}
                      </span>
                      <span className="mt-0.5 shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                        {sample.level}
                      </span>
                    </div>
                    <span className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                      {sample.focus}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <textarea
          id="passage-input"
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          rows={7}
          placeholder="Dán đoạn văn tiếng Anh bạn muốn luyện nói / shadowing vào đây... (hỗ trợ số, tiền tệ như $5, viết tắt như Dr., U.S.)"
          className={`w-full resize-y rounded-xl border bg-slate-50 px-3.5 py-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:bg-[#0B0F19] dark:text-slate-100 dark:placeholder:text-slate-500 ${
            isOverLimit
              ? 'border-rose-500 focus:ring-rose-500/30'
              : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/25 dark:border-slate-700/80 dark:focus:border-indigo-400'
          }`}
        />

        <div className="flex items-start justify-between gap-3 text-xs">
          <span className={isOverLimit ? 'font-medium text-rose-500' : 'text-slate-500 dark:text-slate-400'}>
            {isOverLimit
              ? `Vượt quá giới hạn! Vui lòng rút gọn dưới ${MAX_CHARS.toLocaleString('vi-VN')} ký tự.`
              : 'Khuyên dùng 50–300 từ mỗi bài để luyện shadowing hiệu quả.'}
          </span>
          <span
            className={`shrink-0 font-mono ${
              isOverLimit ? 'font-semibold text-rose-500' : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {charCount.toLocaleString('vi-VN')} / {MAX_CHARS.toLocaleString('vi-VN')}
          </span>
        </div>
      </div>

      {/* Step 1.5: Normalization Preview & Edit */}
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-[#0B0F19]/70">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Chuẩn hoá trước khi đọc
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Đổi số, tiền tệ, viết tắt thành chữ để khớp 100% âm thanh &amp; chữ
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {normPreview && (
              <button
                type="button"
                onClick={() => setNormExpanded((v) => !v)}
                className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                {normExpanded ? 'Thu gọn' : 'Mở rộng'}
              </button>
            )}
            <button
              type="button"
              disabled={isEmpty || isOverLimit || isNormalizing}
              onClick={onNormalize}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {isNormalizing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wand2 className="h-3.5 w-3.5 text-indigo-500" />
              )}
              <span>Xem chuẩn hoá</span>
            </button>
          </div>
        </div>

        {normPreview && normExpanded && (
          <div className="mt-3 max-h-44 space-y-2.5 overflow-y-auto border-t border-slate-200/80 pt-3 pr-1 dark:border-slate-800">
            {changedSpans.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {changedSpans.slice(0, 12).map((sp) => {
                  const [cleanDisp, cleanNorm] = cleanDiffPair(sp.display, sp.normalized)
                  return (
                    <span
                      key={sp.index}
                      className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-700 dark:bg-amber-400/10 dark:text-amber-300"
                    >
                      <span className="font-mono font-semibold">{cleanDisp}</span>
                      <span className="opacity-60">→</span>
                      <span>{cleanNorm}</span>
                    </span>
                  )
                })}
                {changedSpans.length > 12 && (
                  <span className="text-[11px] text-slate-400">
                    +{changedSpans.length - 12} mục khác
                  </span>
                )}
              </div>
            ) : (
              <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Đoạn văn đã sạch, không cần chuyển đổi số/viết tắt.</span>
              </p>
            )}

            <div>
              <label
                htmlFor="normalized-edit"
                className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-slate-400"
              >
                Văn bản gửi cho giọng đọc (bạn có thể chỉnh sửa trực tiếp nếu muốn):
              </label>
              <textarea
                id="normalized-edit"
                value={editedNormalized}
                onChange={(e) => onEditedNormalizedChange(e.target.value)}
                rows={2}
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700/80 dark:bg-[#121826] dark:text-slate-200"
              />
            </div>
          </div>
        )}
      </div>

      {/* Voice Selector */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Chọn giọng đọc Neural
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            US &amp; UK · Nghe thử miễn phí
          </span>
        </div>

        {!voicesLoading && voices.length > 0 && (
          <div className="inline-flex w-fit items-center gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800/80">
            {(
              [
                ['all', `Tất cả (${voices.length})`],
                ['female', `Nữ (${femaleCount})`],
                ['male', `Nam (${maleCount})`],
              ] as ['all' | 'female' | 'male', string][]
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setVoiceFilter(val)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  voiceFilter === val
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-slate-700 dark:text-indigo-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}

        {voicesLoading ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
              />
            ))}
          </div>
        ) : (
          <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto pr-1">
            {filteredVoices.map((v) => {
              const selected = v.id === selectedVoice
              const playingPreview = previewingVoice === v.id
              return (
                <div
                  key={v.id}
                  className={`group flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                    selected
                      ? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-500/30 dark:border-indigo-400/80 dark:bg-indigo-500/15'
                      : 'border-slate-200/80 bg-slate-50/60 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0B0F19]/50 dark:hover:border-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setPreviewError(null)
                      onSelectVoice(v.id)
                    }}
                    className="min-w-0 flex-1 cursor-pointer text-left focus:outline-none"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-slate-700 dark:bg-slate-700/80 dark:text-slate-200">
                        {v.accent}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {v.name}
                      </span>
                      {v.tag_vi && (
                        <span className="rounded-full bg-pink-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-pink-700 dark:bg-pink-400/15 dark:text-pink-300">
                          {v.tag_vi}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {v.description_vi}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handlePreviewVoice(v)}
                    title={playingPreview ? `Dừng nghe thử ${v.name}` : `Nghe thử giọng ${v.name}`}
                    aria-label={playingPreview ? `Dừng nghe thử ${v.name}` : `Nghe thử giọng ${v.name}`}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      playingPreview
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-indigo-50 hover:text-indigo-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {playingPreview ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        <span>Dừng</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>Thử</span>
                      </>
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {previewError && (
          <p className="text-xs text-rose-500 dark:text-rose-400">{previewError}</p>
        )}
      </div>

      {/* Primary Generate Button */}
      <button
        type="button"
        disabled={isEmpty || isOverLimit || isSynthesizing || !selectedVoice}
        onClick={() => {
          setPreviewError(null)
          onSynthesize()
        }}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition hover:bg-indigo-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSynthesizing ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tạo giọng đọc &amp; đồng bộ từ...</span>
          </>
        ) : (
          <>
            <Volume2 className="h-4 w-4" />
            <span>Tạo giọng đọc</span>
          </>
        )}
      </button>
    </aside>
  )
})
