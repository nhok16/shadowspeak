import { useEffect, useRef, useState } from 'react'
import { Check, Image as ImageIcon } from 'lucide-react'
import { BACKGROUND_PRESETS } from '../data/backgrounds'
import type { BackgroundPresetId } from '../types'

interface BackgroundPickerProps {
  value: BackgroundPresetId
  onChange: (id: BackgroundPresetId) => void
}

export function BackgroundPicker({ value, onChange }: BackgroundPickerProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const hasBg = value !== 'none'

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Chọn hình nền dịu dàng"
        title="Chọn hình nền dịu dàng cho không gian luyện tập"
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition sm:px-2.5 ${
          hasBg
            ? 'border-pink-400/60 bg-pink-500/10 text-pink-700 hover:bg-pink-500/20 dark:border-pink-400/50 dark:text-pink-300'
            : 'border-slate-200 bg-slate-100/70 text-slate-700 hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700/80'
        }`}
      >
        <ImageIcon className="h-3.5 w-3.5 text-pink-500 dark:text-pink-400" />
        <span className="hidden lg:inline">Hình nền</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Chọn hình nền dịu dàng"
          className="fixed inset-x-3 top-16 z-50 mx-auto max-w-xs rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-2xl backdrop-blur-md dark:border-slate-700 dark:bg-[#121826]/95 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mx-0 sm:mt-2 sm:w-72 sm:max-w-none"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              Hình nền dịu dàng
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              Áp dụng ngay &amp; tự lưu
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {BACKGROUND_PRESETS.map((bg) => {
              const selected = bg.id === value
              return (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => {
                    onChange(bg.id)
                    setOpen(false)
                  }}
                  className={`group relative overflow-hidden rounded-xl border text-left transition ${
                    selected
                      ? 'border-indigo-500 ring-2 ring-indigo-500/35'
                      : 'border-slate-200 hover:border-indigo-400/70 dark:border-slate-700'
                  }`}
                >
                  <div
                    className={`relative h-14 w-full bg-gradient-to-br ${bg.swatchGradient}`}
                  >
                    {bg.imageUrl && (
                      <img
                        src={bg.imageUrl}
                        alt={bg.label}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    )}
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                  <div className="bg-white/95 px-2 py-1.5 dark:bg-[#0B0F19]/90">
                    <p className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                      {bg.label}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
