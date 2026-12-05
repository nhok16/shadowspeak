import { useMemo, useState } from 'react'
import { RotateCcw, Scissors, X } from 'lucide-react'
import type { ChunkInfo, WordToken } from '../types'

interface ChunkEditorModalProps {
  words: WordToken[]
  chunks: ChunkInfo[]
  onClose: () => void
  onApply: (customBreaks: number[] | null) => void
}

export function ChunkEditorModal({
  words,
  chunks,
  onClose,
  onApply,
}: ChunkEditorModalProps) {
  const sentenceStarts = useMemo(() => {
    const set = new Set<number>()
    let prev = -1
    for (const w of words) {
      if (w.sentence_index !== prev) {
        set.add(w.index)
        prev = w.sentence_index
      }
    }
    return set
  }, [words])

  const [breaks, setBreaks] = useState<Set<number>>(
    () => new Set(chunks.map((c) => c.start_word_idx)),
  )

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
    setBreaks((prev) => {
      const next = new Set(prev)
      if (next.has(wordIdx)) next.delete(wordIdx)
      else next.add(wordIdx)
      return next
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#121826]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Scissors className="h-4 w-4 text-indigo-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Chỉnh sửa chia cụm (Chunk) thủ công
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Bấm vào khoảng trống giữa hai từ để thêm hoặc xoá dấu ngắt <code className="font-mono">/</code> (hiện có {breaks.size} cụm)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ sửa chunk"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {sentences.map(([sIdx, sentWords]) => (
            <div
              key={sIdx}
              className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#0B0F19]/60"
            >
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Câu {sIdx + 1}
              </div>
              <div className="flex flex-wrap items-center gap-y-2 text-base leading-relaxed">
                {sentWords.map((w, localIdx) => {
                  const hasBreakBefore = localIdx > 0 && breaks.has(w.index)
                  return (
                    <span key={w.index} className="inline-flex items-center">
                      {localIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleBreak(w.index)}
                          title={hasBreakBefore ? 'Bấm để gộp cụm' : 'Bấm để tách cụm tại đây'}
                          className={`mx-1 inline-flex h-7 min-w-[22px] items-center justify-center rounded-md font-mono text-xs font-bold transition ${
                            hasBreakBefore
                              ? 'bg-indigo-600 text-white shadow-xs hover:bg-rose-600'
                              : 'bg-slate-200/60 text-slate-400 hover:bg-indigo-500/20 hover:text-indigo-500 dark:bg-slate-800 dark:text-slate-600 dark:hover:text-indigo-300'
                          }`}
                        >
                          {hasBreakBefore ? '/' : '·'}
                        </button>
                      )}
                      <span className="rounded px-1 text-slate-900 dark:text-slate-100">
                        {w.display}
                      </span>
                    </span>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onApply(null)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Khôi phục tự động (spaCy)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Huỷ
            </button>
            <button
              type="button"
              onClick={() => onApply(Array.from(breaks).sort((a, b) => a - b))}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500"
            >
              Áp dụng &amp; cập nhật audio
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
