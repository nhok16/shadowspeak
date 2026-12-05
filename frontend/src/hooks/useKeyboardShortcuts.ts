import { useEffect } from 'react'

interface ShortcutHandlers {
  enabled: boolean
  onTogglePlay: () => void
  onPrevSentence: () => void
  onNextSentence: () => void
  onSpeedUp: () => void
  onSpeedDown: () => void
  onRepeatSentence: () => void
  onToggleIpa: () => void
  onToggleChunk: () => void
  onToggleHelp: () => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

export function useKeyboardShortcuts({
  enabled,
  onTogglePlay,
  onPrevSentence,
  onNextSentence,
  onSpeedUp,
  onSpeedDown,
  onRepeatSentence,
  onToggleIpa,
  onToggleChunk,
  onToggleHelp,
}: ShortcutHandlers) {
  useEffect(() => {
    if (!enabled) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (isEditableTarget(e.target)) return

      switch (e.key) {
        case ' ':
          e.preventDefault()
          onTogglePlay()
          break
        case 'ArrowLeft':
          e.preventDefault()
          onPrevSentence()
          break
        case 'ArrowRight':
          e.preventDefault()
          onNextSentence()
          break
        case 'ArrowUp':
          e.preventDefault()
          onSpeedUp()
          break
        case 'ArrowDown':
          e.preventDefault()
          onSpeedDown()
          break
        case 'r':
        case 'R':
          e.preventDefault()
          onRepeatSentence()
          break
        case 'i':
        case 'I':
          e.preventDefault()
          onToggleIpa()
          break
        case 'c':
        case 'C':
          e.preventDefault()
          onToggleChunk()
          break
        case '?':
          e.preventDefault()
          onToggleHelp()
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    enabled,
    onTogglePlay,
    onPrevSentence,
    onNextSentence,
    onSpeedUp,
    onSpeedDown,
    onRepeatSentence,
    onToggleIpa,
    onToggleChunk,
    onToggleHelp,
  ])
}
