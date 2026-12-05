import { Film, FolderOpen, Keyboard, Moon, Save, Sun, Waves } from 'lucide-react'

interface HeaderProps {
  darkMode: boolean
  savedCount: number
  canExport: boolean
  canSave: boolean
  onToggleTheme: () => void
  onOpenProjects: () => void
  onQuickSave: () => void
  onOpenExport: () => void
  onOpenShortcuts: () => void
}

export function Header({
  darkMode,
  savedCount,
  canExport,
  canSave,
  onToggleTheme,
  onOpenProjects,
  onQuickSave,
  onOpenExport,
  onOpenShortcuts,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B0F19]/85">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/25">
            <Waves className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                ShadowSpeak
              </h1>
              <span className="hidden rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300 sm:inline">
                Shadowing Studio
              </span>
            </div>
            <p className="hidden text-xs text-slate-500 dark:text-slate-400 md:block">
              Luyện nói &amp; Shadowing tiếng Anh chuẩn nhịp điệu dành cho người Việt
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canSave}
            onClick={onQuickSave}
            title="Lưu bài luyện hiện tại"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Save className="h-3.5 w-3.5 text-emerald-500" />
            <span className="hidden sm:inline">Lưu bài</span>
          </button>

          <button
            type="button"
            onClick={onOpenProjects}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FolderOpen className="h-3.5 w-3.5 text-indigo-500" />
            <span className="hidden sm:inline">Bài đã lưu</span>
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Film className="h-3.5 w-3.5" />
            <span>Xuất video</span>
          </button>

          <button
            type="button"
            onClick={onOpenShortcuts}
            title="Xem phím tắt (?)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/70 p-1.5 text-slate-700 transition hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Keyboard className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100/70 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-200/70 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700/80"
            title={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
          >
            {darkMode ? (
              <Sun className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-indigo-600" />
            )}
            <span className="hidden sm:inline">{darkMode ? 'Sáng' : 'Tối'}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
