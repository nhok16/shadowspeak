import { Film, FolderOpen, Keyboard, Moon, Save, Sun, Waves } from 'lucide-react'
import { BackgroundPicker } from './BackgroundPicker'
import type { BackgroundPresetId } from '../types'

interface HeaderProps {
  darkMode: boolean
  backgroundId: BackgroundPresetId
  savedCount: number
  canExport: boolean
  canSave: boolean
  onToggleTheme: () => void
  onBackgroundChange: (id: BackgroundPresetId) => void
  onOpenProjects: () => void
  onQuickSave: () => void
  onOpenExport: () => void
  onOpenShortcuts: () => void
}

export function Header({
  darkMode,
  backgroundId,
  savedCount,
  canExport,
  canSave,
  onToggleTheme,
  onBackgroundChange,
  onOpenProjects,
  onQuickSave,
  onOpenExport,
  onOpenShortcuts,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B0F19]/85">
      <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 py-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/25 sm:h-9 sm:w-9">
            <Waves className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
                ShadowSpeak
              </h1>
              <span className="hidden rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300 md:inline">
                Shadowing Studio
              </span>
            </div>
            <p className="hidden text-xs text-slate-500 dark:text-slate-400 lg:block">
              Luyện nói &amp; Shadowing tiếng Anh chuẩn nhịp điệu dành cho người Việt
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={!canSave}
            onClick={onQuickSave}
            title="Lưu bài luyện hiện tại"
            aria-label="Lưu bài luyện hiện tại"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700 sm:px-2.5"
          >
            <Save className="h-3.5 w-3.5 text-emerald-500" />
            <span className="hidden md:inline">Lưu bài</span>
          </button>

          <button
            type="button"
            onClick={onOpenProjects}
            title="Mở danh sách bài đã lưu"
            aria-label={`Bài đã lưu (${savedCount})`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700 sm:px-2.5"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-500" />
            <span className="hidden md:inline">Bài đã lưu</span>
            {savedCount > 0 && (
              <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.2 font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                {savedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!canExport}
            onClick={onOpenExport}
            title="Xuất video MP4 cho YouTube, phụ đề SRT/VTT hoặc MP3"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3"
          >
            <Film className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Xuất video</span>
            <span className="sm:hidden">Xuất</span>
          </button>

          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Xem phím tắt (?)"
            aria-label="Xem phím tắt"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/70 p-1.5 text-slate-700 transition hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700 sm:inline-flex"
          >
            <Keyboard className="h-4 w-4" />
          </button>

          <BackgroundPicker value={backgroundId} onChange={onBackgroundChange} />

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100/70 px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700/80 sm:px-2.5"
            title={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
          >
            {darkMode ? (
              <Sun className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-indigo-600" />
            )}
            <span className="hidden md:inline">{darkMode ? 'Sáng' : 'Tối'}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
