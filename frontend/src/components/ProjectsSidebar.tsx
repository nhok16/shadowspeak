import { useState } from 'react'
import { Check, FolderOpen, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useModalDismiss } from '../hooks/useModalDismiss'
import type { SavedProjectSummary } from '../types'

interface ProjectsSidebarProps {
  open: boolean
  projects: SavedProjectSummary[]
  activeProjectId: string | null
  canSaveCurrent: boolean
  onClose: () => void
  onSaveCurrent: (title: string) => Promise<void>
  onLoadProject: (id: string) => Promise<void>
  onRenameProject: (id: string, newTitle: string) => Promise<void>
  onDeleteProject: (id: string) => Promise<void>
}

export function ProjectsSidebar({
  open,
  projects,
  activeProjectId,
  canSaveCurrent,
  onClose,
  onSaveCurrent,
  onLoadProject,
  onRenameProject,
  onDeleteProject,
}: ProjectsSidebarProps) {
  const [newTitle, setNewTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')

  useModalDismiss(open && editingId === null, onClose)

  if (!open) return null

  const handleSave = async () => {
    setSaving(true)
    try {
      await onSaveCurrent(newTitle)
      setNewTitle('')
    } finally {
      setSaving(false)
    }
  }

  const handleCommitRename = async (id: string) => {
    if (!editingTitle.trim()) return
    await onRenameProject(id, editingTitle.trim())
    setEditingId(null)
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bài luyện đã lưu"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#121826]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-5 w-5 text-indigo-500" />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Bài luyện đã lưu ({projects.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Lưu bền vững trên trình duyệt &amp; đồng bộ máy chủ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng danh sách bài"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Save current lesson form */}
        <div className="border-b border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0B0F19]/60">
          <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            Lưu bài hiện tại
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Đặt tên bài (để trống sẽ tự đặt)..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#121826] dark:text-slate-100"
            />
            <button
              type="button"
              disabled={!canSaveCurrent || saving}
              onClick={() => void handleSave()}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{saving ? 'Đang lưu...' : 'Lưu bài'}</span>
            </button>
          </div>
        </div>

        {/* Saved projects list */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Chưa có bài luyện nào được lưu. Tạo giọng đọc rồi bấm <strong>Lưu bài</strong> để mở
              lại tức thì lần sau!
            </div>
          ) : (
            projects.map((p) => {
              const isCurrent = p.id === activeProjectId
              const isEditing = editingId === p.id
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-3 transition ${
                    isCurrent
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-slate-200/80 bg-slate-50/50 hover:border-slate-300 dark:border-slate-800 dark:bg-[#0B0F19]/40 dark:hover:border-slate-700'
                  }`}
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleCommitRename(p.id)
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        autoFocus
                        className="flex-1 rounded-lg border border-indigo-500 bg-white px-2.5 py-1 text-xs text-slate-900 focus:outline-none dark:bg-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCommitRename(p.id)}
                        className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-500"
                        title="Lưu tên mới"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void onLoadProject(p.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {p.title}
                        </p>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                          {p.original_text}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-400 dark:text-slate-500">
                          <span>{p.word_count} từ</span>
                          <span>·</span>
                          <span>{p.settings.rate ? `${p.settings.rate}x` : '1.0x'}</span>
                          <span>·</span>
                          <span>{new Date(p.updated_at).toLocaleDateString('vi-VN')}</span>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(p.id)
                            setEditingTitle(p.title)
                          }}
                          title="Đổi tên"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteProject(p.id)}
                          title="Xoá bài"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-500 dark:text-slate-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
