import { Keyboard, X } from 'lucide-react'
import { useModalDismiss } from '../hooks/useModalDismiss'

const SHORTCUTS = [
  { keys: 'Space', desc: 'Phát / Tạm dừng (hoặc sang cụm tiếp khi đang chờ shadowing)' },
  { keys: '← / →', desc: 'Lùi / Tới 1 câu (giữ nguyên trạng thái Pause)' },
  { keys: '↑ / ↓', desc: 'Tăng / Giảm tốc độ đọc (±0.05x)' },
  { keys: 'R', desc: 'Đọc lại câu hiện tại' },
  { keys: 'I', desc: 'Bật / Tắt phiên âm IPA' },
  { keys: 'C', desc: 'Bật / Tắt chế độ tách cụm (Chunk)' },
  { keys: 'Esc', desc: 'Đóng hộp thoại / ngăn kéo đang mở' },
]

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  useModalDismiss(true, onClose)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Phím tắt luyện nhanh"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#121826]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-indigo-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Phím tắt luyện nhanh</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng phím tắt"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 p-5">
          {SHORTCUTS.map((s) => (
            <div
              key={s.keys}
              className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/70 px-3 py-2 text-xs dark:border-slate-800"
            >
              <span className="text-slate-700 dark:text-slate-200">{s.desc}</span>
              <kbd className="shrink-0 rounded-lg border border-slate-300 bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
                {s.keys}
              </kbd>
            </div>
          ))}
          <p className="pt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Phím tắt tự động tạm ngưng khi bạn đang gõ trong ô nhập văn bản.
          </p>
        </div>
      </div>
    </div>
  )
}
