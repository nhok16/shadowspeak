import { memo } from 'react'
import {
  AudioWaveform,
  BookOpen,
  Languages,
  Loader2,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Type,
} from 'lucide-react'
import type { ChunkDisplayStyle, FinalConsonantMode, IpaDisplayMode } from '../types'

interface PracticeToolbarProps {
  ipaMode: IpaDisplayMode
  onIpaModeChange: (mode: IpaDisplayMode) => void
  showWordStress: boolean
  onToggleWordStress: () => void
  showSentenceStress: boolean
  onToggleSentenceStress: () => void
  enhanceStress: boolean
  onToggleEnhanceStress: () => void
  showFinalConsonants: boolean
  onToggleFinalConsonants: () => void
  finalConsonantMode: FinalConsonantMode
  onFinalConsonantModeChange: (mode: FinalConsonantMode) => void
  chunkMode: boolean
  onToggleChunkMode: () => void
  chunkDisplayStyle: ChunkDisplayStyle
  onChunkDisplayStyleChange: (style: ChunkDisplayStyle) => void
  chunkPauseMs: number
  onChunkPauseMsChange: (ms: number) => void
  canEditChunks: boolean
  onOpenChunkEditor: () => void
  showVietnamese: boolean
  isTranslating: boolean
  onToggleVietnamese: () => void
}

const IPA_OPTIONS: { value: IpaDisplayMode; label: string }[] = [
  { value: 'off', label: 'Tắt' },
  { value: 'ruby', label: 'Dưới từ' },
  { value: 'sentence', label: 'Dưới câu' },
]

const FC_MODES: { value: FinalConsonantMode; label: string }[] = [
  { value: 'off', label: 'Tắt' },
  { value: 'light', label: 'Nhẹ' },
  { value: 'medium', label: 'Vừa' },
  { value: 'strong', label: 'Mạnh' },
]

export const PracticeToolbar = memo(function PracticeToolbar({
  ipaMode,
  onIpaModeChange,
  showWordStress,
  onToggleWordStress,
  showSentenceStress,
  onToggleSentenceStress,
  enhanceStress,
  onToggleEnhanceStress,
  showFinalConsonants,
  onToggleFinalConsonants,
  finalConsonantMode,
  onFinalConsonantModeChange,
  chunkMode,
  onToggleChunkMode,
  chunkDisplayStyle,
  onChunkDisplayStyleChange,
  chunkPauseMs,
  onChunkPauseMsChange,
  canEditChunks,
  onOpenChunkEditor,
  showVietnamese,
  isTranslating,
  onToggleVietnamese,
}: PracticeToolbarProps) {
  return (
    <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white/92 px-4 py-3 text-xs shadow-sm backdrop-blur-sm dark:border-slate-800/90 dark:bg-[#121826]/92">
      {/* Row 1: IPA, Stress, Translation */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-indigo-500" />
          <span className="font-medium text-slate-600 dark:text-slate-300">IPA:</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/90">
            {IPA_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onIpaModeChange(opt.value)}
                className={`rounded-md px-2 py-1 font-medium transition ${
                  ipaMode === opt.value
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Type className="h-3.5 w-3.5 text-violet-500" />
          <button
            type="button"
            onClick={onToggleWordStress}
            title="In đậm âm tiết mang trọng âm chính trong từ"
            className={`rounded-lg border px-2.5 py-1 font-medium transition ${
              showWordStress
                ? 'border-violet-500/60 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
            }`}
          >
            Trọng âm từ
          </button>

          <button
            type="button"
            onClick={onToggleSentenceStress}
            title="Làm đậm từ nội dung (content words), làm mờ từ chức năng (a, the, of, to...)"
            className={`rounded-lg border px-2.5 py-1 font-medium transition ${
              showSentenceStress
                ? 'border-violet-500/60 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
            }`}
          >
            Trọng âm câu
          </button>

          <button
            type="button"
            onClick={onToggleEnhanceStress}
            title="Nhấn mạnh âm lượng/nhịp điệu lên content words trong file audio"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-medium transition ${
              enhanceStress
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            <span>Tăng cường trọng âm</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleVietnamese}
          className={`ml-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium transition ${
            showVietnamese
              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
          }`}
        >
          {isTranslating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Languages className="h-3.5 w-3.5" />
          )}
          <span>Dịch tiếng Việt</span>
        </button>
      </div>

      {/* Row 2: Final Consonants & Thought-Group Chunking */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-800/70">
        <div className="flex flex-wrap items-center gap-1.5">
          <AudioWaveform className="h-3.5 w-3.5 text-amber-500" />
          <button
            type="button"
            onClick={onToggleFinalConsonants}
            title="Tô màu âm cuối và hiển thị nhãn phát âm đuôi -s/-ed"
            className={`rounded-lg border px-2.5 py-1 font-medium transition ${
              showFinalConsonants
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
            }`}
          >
            Tô màu âm cuối
          </button>

          <div className="flex items-center gap-1">
            <span className="text-slate-500 dark:text-slate-400">Đọc rõ:</span>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/90">
              {FC_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => onFinalConsonantModeChange(m.value)}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    finalConsonantMode === m.value
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Chunk Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <Scissors className="h-3.5 w-3.5 text-sky-500" />
          <button
            type="button"
            onClick={onToggleChunkMode}
            title="Tự động chia cụm 3–6 từ (spaCy) và chèn khoảng ngắt giữa các cụm (phím tắt: C)"
            className={`rounded-lg border px-2.5 py-1 font-medium transition ${
              chunkMode
                ? 'border-sky-500/60 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
            }`}
          >
            Tách cụm (Chunk)
          </button>

          {canEditChunks && (
            <button
              type="button"
              onClick={onOpenChunkEditor}
              title="Mở trình chỉnh sửa chia cụm: tách/gộp từng từ, chia nhanh theo số từ, nghe thử cụm"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-medium text-sky-700 transition hover:bg-sky-500/20 dark:text-sky-300"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Chỉnh sửa chunk</span>
            </button>
          )}

          {chunkMode && (
            <>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/90">
                <button
                  type="button"
                  onClick={() => onChunkDisplayStyleChange('slash')}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    chunkDisplayStyle === 'slash'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Dấu /
                </button>
                <button
                  type="button"
                  onClick={() => onChunkDisplayStyleChange('tint')}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    chunkDisplayStyle === 'tint'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Màu nền
                </button>
              </div>

              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span>Ngắt:</span>
                <input
                  type="range"
                  min={200}
                  max={1000}
                  step={50}
                  value={chunkPauseMs}
                  onChange={(e) => onChunkPauseMsChange(Number(e.target.value))}
                  className="h-1 w-20 cursor-pointer accent-sky-500"
                />
                <span className="w-11 font-mono text-[11px]">{chunkPauseMs}ms</span>
              </label>
            </>
          )}
        </div>
      </div>
    </div>
  )
})
