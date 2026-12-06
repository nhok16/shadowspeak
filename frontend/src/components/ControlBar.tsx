import {
  ArrowRight,
  Mic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  StepForward,
} from 'lucide-react'
import type { ChunkInfo, ChunkWaitMode } from '../types'

function formatTime(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return `${min}:${sec.toString().padStart(2, '0')}`
}

interface ControlBarProps {
  disabled: boolean
  isPlaying: boolean
  currentTimeMs: number
  durationMs: number
  activeSentenceIndex: number
  totalSentences: number
  loopSentence: boolean
  chunkStepMode: boolean
  chunkWaitMode: ChunkWaitMode
  waitingChunk: ChunkInfo | null
  waitRemainingMs: number
  waitTotalMs: number
  onTogglePlay: () => void
  onSeekMs: (ms: number) => void
  onPrevSentence: () => void
  onNextSentence: () => void
  onReplaySentence: () => void
  onToggleLoopSentence: () => void
  onToggleChunkStepMode: () => void
  onChunkWaitModeChange: (mode: ChunkWaitMode) => void
  onAdvanceChunkWait: () => void
  onReplayWaitingChunk: () => void
}

export function ControlBar({
  disabled,
  isPlaying,
  currentTimeMs,
  durationMs,
  activeSentenceIndex,
  totalSentences,
  loopSentence,
  chunkStepMode,
  chunkWaitMode,
  waitingChunk,
  waitRemainingMs,
  waitTotalMs,
  onTogglePlay,
  onSeekMs,
  onPrevSentence,
  onNextSentence,
  onReplaySentence,
  onToggleLoopSentence,
  onToggleChunkStepMode,
  onChunkWaitModeChange,
  onAdvanceChunkWait,
  onReplayWaitingChunk,
}: ControlBarProps) {
  const progress = durationMs > 0 ? Math.min(100, (currentTimeMs / durationMs) * 100) : 0
  const waitProgress = waitTotalMs > 0 ? Math.max(0, Math.min(100, (waitRemainingMs / waitTotalMs) * 100)) : 0

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-white/92 px-4 py-3 shadow-sm backdrop-blur-sm dark:border-slate-800/90 dark:bg-[#121826]/92">
      {/* Active Chunk-by-Chunk Shadowing Banner */}
      {waitingChunk && (
        <div className="rounded-xl border border-sky-500/50 bg-sky-500/10 p-3 dark:bg-sky-500/15">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-sky-500 text-white">
                <Mic className="h-3.5 w-3.5" />
              </span>
              <div>
                <p className="font-semibold text-sky-900 dark:text-sky-200">
                  Lượt của bạn! Đọc lại cụm {waitingChunk.index + 1}:{' '}
                  <span className="font-bold text-slate-900 dark:text-white">
                    “{waitingChunk.text}”
                  </span>
                </p>
                <p className="text-[11px] text-sky-700/80 dark:text-sky-300/80">
                  {chunkWaitMode === 'auto'
                    ? `Tự chuyển sang cụm tiếp sau ${(waitRemainingMs / 1000).toFixed(1)}s (hoặc bấm Space ngay)`
                    : 'Đọc xong hãy bấm phím Space để nghe cụm tiếp theo'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onReplayWaitingChunk}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-white px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-50 dark:bg-slate-900 dark:text-sky-300"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Nghe lại cụm</span>
              </button>
              <button
                type="button"
                onClick={onAdvanceChunkWait}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
              >
                <span>Cụm tiếp</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {chunkWaitMode === 'auto' && waitTotalMs > 0 && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-sky-500/20">
              <div
                className="h-full rounded-full bg-sky-500 transition-all duration-75"
                style={{ width: `${waitProgress}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Timeline Scrubber */}
      <div className="flex items-center gap-3">
        <span className="w-10 font-mono text-xs text-slate-500 dark:text-slate-400">
          {formatTime(currentTimeMs)}
        </span>
        <div className="relative flex flex-1 items-center">
          <input
            type="range"
            min={0}
            max={Math.max(durationMs, 1)}
            value={Math.min(currentTimeMs, Math.max(durationMs, 1))}
            disabled={disabled}
            onChange={(e) => onSeekMs(Number(e.target.value))}
            aria-label="Thanh tiến độ audio"
            className="h-1.5 w-full cursor-pointer accent-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              background: `linear-gradient(to right, rgb(99 102 241) ${progress}%, rgba(148,163,184,0.25) ${progress}%)`,
            }}
          />
        </div>
        <span className="w-10 text-right font-mono text-xs text-slate-500 dark:text-slate-400">
          {formatTime(durationMs)}
        </span>
      </div>

      {/* Transport Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={onPrevSentence}
            title="Lùi 1 câu (←)"
            className="rounded-xl border border-slate-200 p-2 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={onTogglePlay}
            title="Phát / Tạm dừng (Space)"
            className="inline-flex h-10 min-w-[110px] items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm shadow-indigo-500/30 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {waitingChunk ? (
              <>
                <ArrowRight className="h-4 w-4" />
                <span>Cụm tiếp</span>
              </>
            ) : isPlaying ? (
              <>
                <Pause className="h-4 w-4 fill-current" />
                <span>Tạm dừng</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>Phát</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={onNextSentence}
            title="Tới 1 câu (→)"
            className="rounded-xl border border-slate-200 p-2 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          {totalSentences > 0 && (
            <span className="ml-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Câu {Math.min(activeSentenceIndex + 1, totalSentences)} / {totalSentences}
            </span>
          )}
        </div>

        {/* Sentence Repeat & Chunk-by-Chunk Mode */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={onToggleChunkStepMode}
            title="Đọc xong mỗi cụm sẽ tự dừng chờ bạn đọc lại"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
              chunkStepMode
                ? 'border-sky-500/70 bg-sky-500/15 text-sky-700 dark:border-sky-400/60 dark:text-sky-300'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <StepForward className="h-3.5 w-3.5" />
            <span>Nghe từng chunk</span>
          </button>

          {chunkStepMode && (
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800">
              <button
                type="button"
                onClick={() => onChunkWaitModeChange('auto')}
                className={`rounded-lg px-2 py-1 font-medium transition ${
                  chunkWaitMode === 'auto'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Tự chờ 1.5×
              </button>
              <button
                type="button"
                onClick={() => onChunkWaitModeChange('space')}
                className={`rounded-lg px-2 py-1 font-medium transition ${
                  chunkWaitMode === 'space'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Bấm Space
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={disabled}
            onClick={onReplaySentence}
            title="Đọc lại câu hiện tại (R)"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Đọc lại câu</span>
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={onToggleLoopSentence}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
              loopSentence
                ? 'border-amber-500/70 bg-amber-500/15 text-amber-700 dark:border-amber-400/60 dark:text-amber-300'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span>{loopSentence ? 'Đang lặp câu' : 'Lặp câu này'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
