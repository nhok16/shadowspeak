import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Merge,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react'
import type { ChunkInfo, WordToken } from '../types'
import { useModalDismiss } from '../hooks/useModalDismiss'
import {
  buildPresetBreaks,
  getSentenceStartSet,
  type ChunkPreset,
} from '../utils/chunkUtils'

interface ChunkEditorModalProps {
  words: WordToken[]
  chunks: ChunkInfo[]
  audioUrl: string | null
  chunkPauseMs: number
  onPauseMainAudio?: () => void
  onClose: () => void
  onApplyInstant: (customBreaks: number[], pauseMs: number) => void
  onApplyWithAudio: (customBreaks: number[] | null, pauseMs: number) => void
}

const PRESET_BUTTONS: { id: ChunkPreset; label: string }[] = [
  { id: 'punct', label: 'Theo dấu câu' },
  { id: 'every3', label: 'Mỗi 3 từ' },
  { id: 'every4', label: 'Mỗi 4 từ' },
  { id: 'every5', label: 'Mỗi 5 từ' },
  { id: 'every6', label: 'Mỗi 6 từ' },
  { id: 'sentence', label: 'Gộp theo câu' },
]

export function ChunkEditorModal({
  words,
  chunks,
  audioUrl,
  chunkPauseMs,
  onPauseMainAudio,
  onClose,
  onApplyInstant,
  onApplyWithAudio,
}: ChunkEditorModalProps) {
  const sentenceStarts = useMemo(() => getSentenceStartSet(words), [words])

  const [breaks, setBreaks] = useState<Set<number>>(
    () => new Set(chunks.map((c) => c.start_word_idx)),
  )
  const [activePreset, setActivePreset] = useState<ChunkPreset | null>(null)
  const [pauseMs, setPauseMs] = useState(chunkPauseMs)
  const [playingChunkKey, setPlayingChunkKey] = useState<string | null>(null)

  const previewAudioRef = useRef<HTMLAudioElement | null>(null)
  const stopRafRef = useRef<number | null>(null)
  const previewReqIdRef = useRef(0)

  const stopPreview = useCallback(() => {
    previewReqIdRef.current += 1
    if (stopRafRef.current !== null) {
      cancelAnimationFrame(stopRafRef.current)
      stopRafRef.current = null
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.onloadedmetadata = null
      previewAudioRef.current.onended = null
      previewAudioRef.current.pause()
    }
    setPlayingChunkKey(null)
  }, [])

  const handleClose = useCallback(() => {
    stopPreview()
    onClose()
  }, [stopPreview, onClose])

  useModalDismiss(true, handleClose)

  useEffect(() => {
    return () => {
      stopPreview()
    }
  }, [stopPreview])

  const sentences = useMemo(() => {
    const map = new Map<number, WordToken[]>()
    for (const w of words) {
      const arr = map.get(w.sentence_index) ?? []
      arr.push(w)
      map.set(w.sentence_index, arr)
    }
    return Array.from(map.entries())
  }, [words])

  const toggleBreak = (wordIdx: number) => {
    if (sentenceStarts.has(wordIdx)) return // Sentence starts always start a chunk
    setActivePreset(null)
    setBreaks((prev) => {
      const next = new Set(prev)
      if (next.has(wordIdx)) next.delete(wordIdx)
      else next.add(wordIdx)
      return next
    })
  }

  const mergeSentence = (sentWords: WordToken[]) => {
    if (sentWords.length <= 1) return
    setActivePreset(null)
    setBreaks((prev) => {
      const next = new Set(prev)
      for (let i = 1; i < sentWords.length; i++) {
        next.delete(sentWords[i].index)
      }
      return next
    })
  }

  const applyPreset = (preset: ChunkPreset) => {
    setActivePreset(preset)
    setBreaks(new Set(buildPresetBreaks(words, preset)))
  }

  const handlePreviewChunk = (chunkKey: string, chunkWords: WordToken[]) => {
    if (!audioUrl || chunkWords.length === 0) return
    if (playingChunkKey === chunkKey) {
      stopPreview()
      return
    }
    stopPreview()
    onPauseMainAudio?.()

    const reqId = ++previewReqIdRef.current
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio()
    }
    const audio = previewAudioRef.current
    if (audio.src !== audioUrl) {
      audio.src = audioUrl
    }
    const startSec = chunkWords[0].start_ms / 1000
    const endSec = (chunkWords[chunkWords.length - 1].end_ms + 40) / 1000

    setPlayingChunkKey(chunkKey)

    const startPlayback = () => {
      if (previewReqIdRef.current !== reqId) return
      audio.currentTime = startSec
      audio.onended = () => {
        if (previewReqIdRef.current === reqId) setPlayingChunkKey(null)
      }
      void audio
        .play()
        .then(() => {
          if (previewReqIdRef.current !== reqId) {
            audio.pause()
            return
          }
          const watch = () => {
            if (previewReqIdRef.current !== reqId) return
            if (!previewAudioRef.current || previewAudioRef.current.paused) {
              setPlayingChunkKey(null)
              return
            }
            if (previewAudioRef.current.currentTime >= endSec) {
              previewAudioRef.current.pause()
              setPlayingChunkKey(null)
              return
            }
            stopRafRef.current = requestAnimationFrame(watch)
          }
          stopRafRef.current = requestAnimationFrame(watch)
        })
        .catch(() => {
          if (previewReqIdRef.current === reqId) setPlayingChunkKey(null)
        })
    }

    if (audio.readyState >= 1) {
      startPlayback()
    } else {
      audio.onloadedmetadata = () => {
        audio.onloadedmetadata = null
        startPlayback()
      }
      audio.load()
    }
  }

  const sortedBreaks = useMemo(() => Array.from(breaks).sort((a, b) => a - b), [breaks])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chỉnh sửa chia cụm (Chunk)"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#121826]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-500">
              <Scissors className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Chỉnh sửa chia cụm (Chunk)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bấm dấu <code className="font-mono font-bold">/</code> hoặc <code className="font-mono font-bold">·</code> giữa hai từ để tách hoặc gộp cụm · Hiện có{' '}
                <strong className="text-sky-600 dark:text-sky-400">{breaks.size} cụm</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Đóng cửa sổ sửa chunk"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick Presets & Pause Slider */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-slate-50/80 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#0B0F19]/60">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-medium text-slate-500 dark:text-slate-400">Chia nhanh:</span>
            {PRESET_BUTTONS.map((p) => {
              const isSelected = activePreset === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => applyPreset(p.id)}
                  className={`rounded-lg border px-2.5 py-1 font-medium transition ${
                    isSelected
                      ? 'border-sky-500 bg-sky-600 text-white shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-sky-500 dark:hover:bg-sky-500/20 dark:hover:text-sky-200'
                  }`}
                >
                  {p.label}
                </button>
              )
            })}
          </div>

          <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <span className="font-medium">Khoảng ngắt audio:</span>
            <input
              type="range"
              min={200}
              max={1000}
              step={50}
              value={pauseMs}
              onChange={(e) => setPauseMs(Number(e.target.value))}
              className="h-1 w-24 cursor-pointer accent-sky-500"
            />
            <span className="w-12 font-mono text-[11px] font-semibold">{pauseMs}ms</span>
          </label>
        </div>

        {/* Sentence & Chunk Visual Editor */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {sentences.map(([sIdx, sentWords]) => {
            // Group words in this sentence by current `breaks` state
            const sentChunks: WordToken[][] = []
            for (const w of sentWords) {
              if (sentChunks.length === 0 || breaks.has(w.index)) {
                sentChunks.push([w])
              } else {
                sentChunks[sentChunks.length - 1].push(w)
              }
            }

            return (
              <div
                key={sIdx}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#0B0F19]/60"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Câu {sIdx + 1} · {sentChunks.length} cụm ({sentWords.length} từ)
                  </span>
                  {sentChunks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => mergeSentence(sentWords)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <Merge className="h-3 w-3" />
                      <span>Gộp câu này</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-y-2.5 text-base leading-relaxed">
                  {sentChunks.map((chunkWords, cLocalIdx) => {
                    const chunkKey = `${sIdx}-${chunkWords[0].index}`
                    const isPlaying = playingChunkKey === chunkKey
                    const pillBg =
                      cLocalIdx % 2 === 0
                        ? 'border-sky-500/30 bg-sky-500/10 dark:border-sky-400/25 dark:bg-sky-400/10'
                        : 'border-amber-500/30 bg-amber-500/10 dark:border-amber-400/25 dark:bg-amber-400/10'

                    return (
                      <span key={chunkKey} className="inline-flex items-center">
                        {cLocalIdx > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleBreak(chunkWords[0].index)}
                            title="Bấm để gộp 2 cụm này lại"
                            className="mx-1.5 inline-flex h-7 min-w-[24px] items-center justify-center rounded-md bg-sky-600 font-mono text-xs font-bold text-white shadow-xs transition hover:bg-rose-600"
                          >
                            /
                          </button>
                        )}

                        <span
                          className={`inline-flex flex-wrap items-center gap-y-1 rounded-xl border px-2 py-1 ${pillBg}`}
                        >
                          {audioUrl && (
                            <button
                              type="button"
                              onClick={() => handlePreviewChunk(chunkKey, chunkWords)}
                              title={isPlaying ? 'Dừng nghe thử' : 'Nghe thử cụm này'}
                              className={`mr-1 inline-flex h-6 w-6 items-center justify-center rounded-lg transition ${
                                isPlaying
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-white/80 text-slate-600 hover:bg-sky-500 hover:text-white dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {isPlaying ? (
                                <Square className="h-2.5 w-2.5 fill-current" />
                              ) : (
                                <Volume2 className="h-3 w-3" />
                              )}
                            </button>
                          )}

                          {chunkWords.map((w, wLocalIdx) => (
                            <span key={w.index} className="inline-flex items-center">
                              {wLocalIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => toggleBreak(w.index)}
                                  title="Bấm để tách cụm tại đây"
                                  className="mx-0.5 inline-flex h-6 min-w-[18px] items-center justify-center rounded font-mono text-xs font-bold text-slate-400 transition hover:bg-sky-600 hover:text-white dark:text-slate-500"
                                >
                                  ·
                                </button>
                              )}
                              <span className="px-0.5 text-slate-900 dark:text-slate-100">
                                {w.display}
                              </span>
                            </span>
                          ))}

                          <span className="ml-1.5 rounded bg-black/5 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 dark:bg-white/10 dark:text-slate-400">
                            {chunkWords.length} từ
                          </span>
                        </span>
                      </span>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              stopPreview()
              onApplyWithAudio(null, pauseMs)
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Khôi phục tự động (spaCy)</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={() => {
                stopPreview()
                onApplyInstant(sortedBreaks, pauseMs)
              }}
              title="Cập nhật ngay hiển thị chia cụm & chế độ Nghe từng chunk không cần đợi tạo lại audio"
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/50 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-500/25 dark:text-sky-200"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Lưu nhanh (tức thì)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopPreview()
                onApplyWithAudio(sortedBreaks, pauseMs)
              }}
              title="Tạo lại file audio có chèn khoảng lặng thật giữa các cụm vừa chỉnh"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Áp dụng &amp; tạo audio ngắt</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
