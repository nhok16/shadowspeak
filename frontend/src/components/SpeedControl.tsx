import { Gauge, Loader2 } from 'lucide-react'

const PRESETS = [
  { rate: 0.6, label: 'Mới tập' },
  { rate: 0.8, label: 'Shadowing' },
  { rate: 1.0, label: 'Tự nhiên' },
]

interface SpeedControlProps {
  rate: number
  onChange: (rate: number) => void
  isSwitchingRate: boolean
}

export function SpeedControl({ rate, onChange, isSwitchingRate }: SpeedControlProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
        <Gauge className="h-4 w-4 text-indigo-500" />
        <span>Tốc độ</span>
        <span className="min-w-[3rem] rounded-md bg-indigo-500/10 px-1.5 py-0.5 text-center font-mono text-xs font-semibold text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300">
          {rate.toFixed(2)}x
        </span>
      </div>

      <input
        type="range"
        min={0.5}
        max={1.5}
        step={0.05}
        value={rate}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="Tốc độ đọc TTS"
        className="h-1.5 w-28 cursor-pointer accent-indigo-500 sm:w-36"
      />

      <div className="flex items-center gap-1">
        {PRESETS.map((p) => {
          const active = Math.abs(rate - p.rate) < 0.005
          return (
            <button
              key={p.rate}
              type="button"
              onClick={() => onChange(p.rate)}
              className={`rounded-lg px-2 py-1 text-xs font-medium transition ${
                active
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {p.rate.toFixed(1)}x {p.label}
            </button>
          )
        })}
      </div>

      {isSwitchingRate && (
        <span className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Đang cập nhật giọng...</span>
        </span>
      )}
    </div>
  )
}
