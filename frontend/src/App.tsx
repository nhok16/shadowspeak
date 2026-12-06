import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, CloudSun, RefreshCw, X } from 'lucide-react'
import {
  ApiError,
  apiUrl,
  createProject,
  deleteProject,
  fetchProjectDetail,
  fetchProjects,
  fetchVoices,
  normalizePassage,
  renameProject,
  synthesizePassage,
  synthesizeSingleWord,
  translateSentences,
} from './api/client'
import { ControlBar } from './components/ControlBar'
import { FinalConsonantPanel } from './components/FinalConsonantPanel'
import { Header } from './components/Header'
import { InputPanel, SAMPLE_PASSAGE } from './components/InputPanel'
import { PracticeToolbar } from './components/PracticeToolbar'
import { ShadowRecorderPanel } from './components/ShadowRecorderPanel'
import { SpeedControl } from './components/SpeedControl'
import { TeleprompterView } from './components/TeleprompterView'
import { WordPracticeCard } from './components/WordPracticeCard'
import { getBackgroundPreset } from './data/backgrounds'

const ChunkEditorModal = lazy(() =>
  import('./components/ChunkEditorModal').then((m) => ({ default: m.ChunkEditorModal })),
)
const ExportVideoModal = lazy(() =>
  import('./components/ExportVideoModal').then((m) => ({ default: m.ExportVideoModal })),
)
const ProjectsSidebar = lazy(() =>
  import('./components/ProjectsSidebar').then((m) => ({ default: m.ProjectsSidebar })),
)
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })),
)
import { useAudioSync } from './hooks/useAudioSync'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import {
  deleteLocalProject,
  getLocalProjectDetail,
  listLocalProjects,
  mergeRemoteAndLocalProjects,
  renameLocalProject,
  upsertLocalProject,
} from './utils/projectStorage'
import { rebuildChunksFromBreaks } from './utils/chunkUtils'
import type {
  BackgroundPresetId,
  ChunkDisplayStyle,
  ChunkWaitMode,
  FinalConsonantMode,
  IpaDisplayMode,
  NormalizeResponse,
  SavedProjectSummary,
  SynthesizeResponse,
  SynthesizeWordResponse,
  VideoBgPreset,
  VoiceInfo,
  WordToken,
} from './types'

const PREFS_KEY = 'shadowspeak_prefs_v1'

function loadSavedPrefs(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export default function App() {
  const initialPrefs = useRef(loadSavedPrefs()).current

  const [darkMode, setDarkMode] = useState(
    typeof initialPrefs.darkMode === 'boolean' ? initialPrefs.darkMode : true,
  )
  const [backgroundId, setBackgroundId] = useState<BackgroundPresetId>(
    typeof initialPrefs.backgroundId === 'string'
      ? (initialPrefs.backgroundId as BackgroundPresetId)
      : 'none',
  )
  const [text, setText] = useState('')
  const [voices, setVoices] = useState<VoiceInfo[]>([])
  const [voicesLoading, setVoicesLoading] = useState(true)
  const [selectedVoice, setSelectedVoice] = useState(
    typeof initialPrefs.voice === 'string' ? initialPrefs.voice : 'en-US-AvaNeural',
  )
  const [rate, setRate] = useState(
    typeof initialPrefs.rate === 'number' ? initialPrefs.rate : 1.0,
  )

  // Phase 2 Practice Modes
  const [ipaMode, setIpaMode] = useState<IpaDisplayMode>(
    (initialPrefs.ipaMode as IpaDisplayMode) || 'ruby',
  )
  const [showWordStress, setShowWordStress] = useState(
    typeof initialPrefs.showWordStress === 'boolean' ? initialPrefs.showWordStress : true,
  )
  const [showSentenceStress, setShowSentenceStress] = useState(
    typeof initialPrefs.showSentenceStress === 'boolean' ? initialPrefs.showSentenceStress : false,
  )
  const [enhanceStress, setEnhanceStress] = useState(false)
  const [showFinalConsonants, setShowFinalConsonants] = useState(
    typeof initialPrefs.showFinalConsonants === 'boolean' ? initialPrefs.showFinalConsonants : true,
  )
  const [finalConsonantMode, setFinalConsonantMode] = useState<FinalConsonantMode>('off')
  const [showVietnamese, setShowVietnamese] = useState(false)
  const [translations, setTranslations] = useState<string[]>([])
  const [translatedForKey, setTranslatedForKey] = useState<string | null>(null)
  const [isTranslating, setIsTranslating] = useState(false)

  // Phase 3 Chunking Modes
  const [chunkMode, setChunkMode] = useState(false)
  const [chunkDisplayStyle, setChunkDisplayStyle] = useState<ChunkDisplayStyle>('slash')
  const [chunkPauseMs, setChunkPauseMs] = useState(450)
  const [customChunkBreaks, setCustomChunkBreaks] = useState<number[] | null>(null)
  const [chunkEditorOpen, setChunkEditorOpen] = useState(false)
  const [chunkStepMode, setChunkStepMode] = useState(false)
  const [chunkWaitMode, setChunkWaitMode] = useState<ChunkWaitMode>('auto')

  // Phase 4 & 5 Modals & Saved Projects
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [projectsOpen, setProjectsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [projects, setProjects] = useState<SavedProjectSummary[]>([])
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null)
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  // Single-word pronunciation coach & slow drill state
  const [practiceTarget, setPracticeTarget] = useState<{
    word: string
    wordIndex: number | null
  } | null>(null)
  const [activeWordDrill, setActiveWordDrill] = useState<SynthesizeWordResponse | null>(null)
  const [loadingWord, setLoadingWord] = useState<string | null>(null)
  const [wordLoadingSpeed, setWordLoadingSpeed] = useState<'normal' | 'slow' | null>(null)
  const [masteredWords, setMasteredWords] = useState<Set<string>>(() => new Set())
  const wordAudioRef = useRef<HTMLAudioElement | null>(null)
  const wordClipCacheRef = useRef<Map<string, SynthesizeWordResponse>>(new Map())
  const practiceCardRef = useRef<HTMLDivElement | null>(null)

  const [normPreview, setNormPreview] = useState<NormalizeResponse | null>(null)
  const [editedNormalized, setEditedNormalized] = useState('')
  const [isNormalizing, setIsNormalizing] = useState(false)
  const [isSynthesizing, setIsSynthesizing] = useState(false)
  const [isUpdatingAudio, setIsUpdatingAudio] = useState(false)
  const [serverWaking, setServerWaking] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [result, setResult] = useState<SynthesizeResponse | null>(null)
  const [fontSize, setFontSize] = useState(
    typeof initialPrefs.fontSize === 'number' ? initialPrefs.fontSize : 28,
  )
  const [lineHeight, setLineHeight] = useState(
    typeof initialPrefs.lineHeight === 'number' ? initialPrefs.lineHeight : 1.9,
  )

  const rateDebounceRef = useRef<number | null>(null)
  const chunkPauseDebounceRef = useRef<number | null>(null)
  const optionsDebounceRef = useRef<number | null>(null)
  const synthAbortRef = useRef<AbortController | null>(null)
  const wordDrillAbortRef = useRef<AbortController | null>(null)
  const toastTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (rateDebounceRef.current !== null) window.clearTimeout(rateDebounceRef.current)
      if (chunkPauseDebounceRef.current !== null) window.clearTimeout(chunkPauseDebounceRef.current)
      if (optionsDebounceRef.current !== null) window.clearTimeout(optionsDebounceRef.current)
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
      synthAbortRef.current?.abort()
      wordDrillAbortRef.current?.abort()
      wordAudioRef.current?.pause()
    }
  }, [])

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2800)
  }, [])

  // Persist user UI preferences to localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          darkMode,
          backgroundId,
          voice: selectedVoice,
          rate,
          ipaMode,
          showWordStress,
          showSentenceStress,
          showFinalConsonants,
          fontSize,
          lineHeight,
        }),
      )
    } catch {
      // ignore storage quota errors
    }
  }, [
    darkMode,
    backgroundId,
    selectedVoice,
    rate,
    ipaMode,
    showWordStress,
    showSentenceStress,
    showFinalConsonants,
    fontSize,
    lineHeight,
  ])

  const loadVoices = useCallback(async () => {
    setVoicesLoading(true)
    const wakeTimer = window.setTimeout(() => setServerWaking(true), 3000)
    try {
      let lastErr: unknown = null
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const list = await fetchVoices()
          setVoices(list)
          setServerWaking(false)
          if (list.length > 0) {
            setSelectedVoice((cur) => (list.some((v) => v.id === cur) ? cur : list[0].id))
          }
          return
        } catch (err) {
          lastErr = err
          if (attempt < 2) {
            setServerWaking(true)
            await new Promise((r) => window.setTimeout(r, 3500))
          }
        }
      }
      setErrorMsg(lastErr instanceof Error ? lastErr.message : 'Không thể tải danh sách giọng đọc.')
    } finally {
      window.clearTimeout(wakeTimer)
      setServerWaking(false)
      setVoicesLoading(false)
    }
  }, [])

  const refreshProjects = useCallback(async () => {
    // Immediately hydrate from durable local storage so lessons never vanish on Render restarts
    setProjects(listLocalProjects())
    try {
      const remote = await fetchProjects()
      setProjects(mergeRemoteAndLocalProjects(remote))
    } catch {
      // keep local projects silently
    }
  }, [])

  useEffect(() => {
    void loadVoices()
    void refreshProjects()
  }, [loadVoices, refreshProjects])

  const audioSync = useAudioSync(
    result?.audio_url ? apiUrl(result.audio_url) : null,
    result?.words ?? [],
    result?.sentences ?? [],
    result?.chunks ?? [],
    result?.duration_ms ?? 0,
    chunkStepMode,
    chunkWaitMode,
  )

  const handleTextChange = useCallback(
    (val: string) => {
      setText(val)
      if (!normPreview || val.trim() !== normPreview.original_text) {
        setNormPreview(null)
        setEditedNormalized('')
        setCustomChunkBreaks(null)
      }
    },
    [normPreview],
  )

  const handleNormalize = useCallback(async () => {
    setErrorMsg(null)
    setIsNormalizing(true)
    try {
      const res = await normalizePassage(text)
      setNormPreview(res)
      setEditedNormalized(res.normalized_text)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể chuẩn hoá văn bản.')
    } finally {
      setIsNormalizing(false)
    }
  }, [text])

  const runSynthesize = useCallback(
    async (overrides?: {
      rate?: number
      finalConsonantMode?: FinalConsonantMode
      enhanceStress?: boolean
      chunkMode?: boolean
      chunkPauseMs?: number
      customChunkBreaks?: number[] | null
      preserveWordIdx?: number
      resumePlay?: boolean
      isAudioUpdate?: boolean
    }) => {
      if (!text.trim()) return
      synthAbortRef.current?.abort()
      const controller = new AbortController()
      synthAbortRef.current = controller

      const targetRate = overrides?.rate ?? rate
      const targetFcMode = overrides?.finalConsonantMode ?? finalConsonantMode
      const targetEnhanceStress = overrides?.enhanceStress ?? enhanceStress
      const targetChunkMode = overrides?.chunkMode ?? chunkMode
      const targetChunkPause = overrides?.chunkPauseMs ?? chunkPauseMs
      const targetCustomBreaks =
        overrides && 'customChunkBreaks' in overrides
          ? overrides.customChunkBreaks
          : customChunkBreaks

      setErrorMsg(null)
      if (overrides?.isAudioUpdate) setIsUpdatingAudio(true)
      else setIsSynthesizing(true)

      try {
        const res = await synthesizePassage(
          {
            text,
            normalized_text: editedNormalized.trim() || null,
            voice: selectedVoice,
            rate: targetRate,
            final_consonant_mode: targetFcMode,
            enhance_stress: targetEnhanceStress,
            chunk_mode: targetChunkMode,
            chunk_pause_ms: targetChunkPause,
            custom_chunk_breaks: targetCustomBreaks,
          },
          controller.signal,
        )

        if (overrides?.preserveWordIdx !== undefined && overrides.preserveWordIdx >= 0) {
          const clampedIdx = Math.min(overrides.preserveWordIdx, Math.max(0, res.words.length - 1))
          const targetMs = res.words[clampedIdx]?.start_ms ?? 0
          audioSync.scheduleSwapAtWord(targetMs, Boolean(overrides.resumePlay), apiUrl(res.audio_url))
        }

        if (result && res.original_text !== result.original_text) {
          setTranslations([])
          setTranslatedForKey(null)
          setPracticeTarget(null)
          setActiveWordDrill(null)
          setMasteredWords(new Set())
        }

        setResult(res)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        if (err instanceof ApiError || err instanceof Error) {
          setErrorMsg(err.message)
        } else {
          setErrorMsg('Đã xảy ra lỗi khi tạo giọng đọc. Vui lòng thử lại.')
        }
      } finally {
        if (synthAbortRef.current === controller) {
          setIsSynthesizing(false)
          setIsUpdatingAudio(false)
        }
      }
    },
    [
      text,
      editedNormalized,
      selectedVoice,
      rate,
      finalConsonantMode,
      enhanceStress,
      chunkMode,
      chunkPauseMs,
      customChunkBreaks,
      audioSync,
      result,
    ],
  )

  const isMainAudioPlaying = useCallback(() => {
    const audio = audioSync.audioRef.current
    return Boolean(audio && !audio.paused && !audio.ended)
  }, [audioSync.audioRef])

  const handleRateChange = useCallback(
    (newRate: number) => {
      const clamped = Math.max(0.5, Math.min(1.5, Math.round(newRate * 20) / 20))
      setRate(clamped)

      if (!result) return
      if (rateDebounceRef.current !== null) {
        window.clearTimeout(rateDebounceRef.current)
      }

      rateDebounceRef.current = window.setTimeout(() => {
        const wordIdx = Math.max(0, audioSync.activeWordRef.current)
        const wasPlaying = isMainAudioPlaying()
        void runSynthesize({
          rate: clamped,
          preserveWordIdx: wordIdx,
          resumePlay: wasPlaying,
          isAudioUpdate: true,
        })
      }, 250)
    },
    [result, audioSync.activeWordRef, isMainAudioPlaying, runSynthesize],
  )

  const scheduleOptionsResynth = useCallback(
    (overrides: {
      finalConsonantMode?: FinalConsonantMode
      enhanceStress?: boolean
      chunkMode?: boolean
    }) => {
      if (!result) return
      if (optionsDebounceRef.current !== null) {
        window.clearTimeout(optionsDebounceRef.current)
      }
      optionsDebounceRef.current = window.setTimeout(() => {
        const wordIdx = Math.max(0, audioSync.activeWordRef.current)
        const wasPlaying = isMainAudioPlaying()
        void runSynthesize({
          ...overrides,
          preserveWordIdx: wordIdx,
          resumePlay: wasPlaying,
          isAudioUpdate: true,
        })
      }, 220)
    },
    [result, audioSync.activeWordRef, isMainAudioPlaying, runSynthesize],
  )

  const handleFinalConsonantModeChange = useCallback(
    (mode: FinalConsonantMode) => {
      setFinalConsonantMode(mode)
      scheduleOptionsResynth({ finalConsonantMode: mode })
    },
    [scheduleOptionsResynth],
  )

  const handleToggleEnhanceStress = useCallback(() => {
    const next = !enhanceStress
    setEnhanceStress(next)
    if (next && !showSentenceStress) setShowSentenceStress(true)
    scheduleOptionsResynth({ enhanceStress: next })
  }, [enhanceStress, showSentenceStress, scheduleOptionsResynth])

  const handleToggleChunkMode = useCallback(() => {
    const next = !chunkMode
    setChunkMode(next)
    scheduleOptionsResynth({ chunkMode: next })
  }, [chunkMode, scheduleOptionsResynth])

  const handleChunkPauseMsChange = useCallback(
    (ms: number) => {
      setChunkPauseMs(ms)
      if (!result || !chunkMode) return
      if (chunkPauseDebounceRef.current !== null) {
        window.clearTimeout(chunkPauseDebounceRef.current)
      }
      chunkPauseDebounceRef.current = window.setTimeout(() => {
        const wordIdx = Math.max(0, audioSync.activeWordRef.current)
        const wasPlaying = isMainAudioPlaying()
        void runSynthesize({
          chunkPauseMs: ms,
          preserveWordIdx: wordIdx,
          resumePlay: wasPlaying,
          isAudioUpdate: true,
        })
      }, 300)
    },
    [result, chunkMode, audioSync.activeWordRef, isMainAudioPlaying, runSynthesize],
  )

  const handleApplyChunksInstant = useCallback(
    (breaks: number[], pauseMs: number) => {
      setCustomChunkBreaks(breaks)
      setChunkPauseMs(pauseMs)
      setChunkMode(true)
      setChunkEditorOpen(false)
      let chunkCount = breaks.length
      setResult((prev) => {
        if (!prev) return prev
        const rebuilt = rebuildChunksFromBreaks(prev.words, breaks)
        chunkCount = rebuilt.chunks.length
        return {
          ...prev,
          words: rebuilt.words,
          chunks: rebuilt.chunks,
          chunk_mode: true,
          chunk_pause_ms: pauseMs,
        }
      })
      showToast(`Đã cập nhật chia cụm (${chunkCount} cụm)!`)
    },
    [showToast],
  )

  const handleApplyCustomChunks = useCallback(
    (breaks: number[] | null, pauseMs?: number) => {
      const targetPause = pauseMs ?? chunkPauseMs
      setCustomChunkBreaks(breaks)
      setChunkPauseMs(targetPause)
      setChunkMode(true)
      setChunkEditorOpen(false)
      if (!result) return
      void runSynthesize({
        chunkMode: true,
        chunkPauseMs: targetPause,
        customChunkBreaks: breaks,
        preserveWordIdx: 0,
        resumePlay: false,
        isAudioUpdate: true,
      })
    },
    [chunkPauseMs, result, runSynthesize],
  )

  // --- Saved Projects CRUD handlers ---

  const handleSaveProject = async (title: string) => {
    if (!text.trim()) return
    const autoTitle =
      title.trim() ||
      text
        .trim()
        .split(/\s+/)
        .slice(0, 7)
        .join(' ') + (text.trim().split(/\s+/).length > 7 ? '...' : '')

    const settingsPayload = {
      voice: selectedVoice,
      rate,
      ipaMode,
      showWordStress,
      showSentenceStress,
      enhanceStress,
      showFinalConsonants,
      finalConsonantMode,
      chunkMode,
      chunkDisplayStyle,
      chunkPauseMs,
      customChunkBreaks,
      fontSize,
      lineHeight,
    }
    const normStr = editedNormalized.trim() || result?.normalized_text || text

    try {
      let saved
      try {
        saved = await createProject({
          title: autoTitle,
          original_text: text,
          normalized_text: normStr,
          settings: settingsPayload,
          result,
          audio_key: result?.audio_key ?? null,
        })
      } catch {
        // Fallback local save if backend is temporarily unreachable
        const now = new Date().toISOString()
        saved = {
          id: `local_${Date.now().toString(36)}`,
          title: autoTitle,
          original_text: text,
          normalized_text: normStr,
          settings: settingsPayload,
          result,
          audio_key: result?.audio_key ?? null,
          word_count: text.trim().split(/\s+/).length,
          created_at: now,
          updated_at: now,
        }
      }
      upsertLocalProject(saved)
      setActiveProjectId(saved.id)
      await refreshProjects()
      showToast(`Đã lưu bài “${saved.title}”!`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu bài luyện.')
    }
  }

  const handleLoadProject = async (id: string) => {
    try {
      let proj = getLocalProjectDetail(id)
      if (!proj) {
        proj = await fetchProjectDetail(id)
        upsertLocalProject(proj)
      }
      setActiveProjectId(proj.id)
      setText(proj.original_text)
      setEditedNormalized(proj.normalized_text)
      setNormPreview(null)

      const s = proj.settings
      if (s.voice) setSelectedVoice(s.voice)
      if (typeof s.rate === 'number') setRate(s.rate)
      if (s.ipaMode) setIpaMode(s.ipaMode)
      if (typeof s.showWordStress === 'boolean') setShowWordStress(s.showWordStress)
      if (typeof s.showSentenceStress === 'boolean') setShowSentenceStress(s.showSentenceStress)
      if (typeof s.enhanceStress === 'boolean') setEnhanceStress(s.enhanceStress)
      if (typeof s.showFinalConsonants === 'boolean') setShowFinalConsonants(s.showFinalConsonants)
      if (s.finalConsonantMode) setFinalConsonantMode(s.finalConsonantMode)
      if (typeof s.chunkMode === 'boolean') setChunkMode(s.chunkMode)
      if (s.chunkDisplayStyle) setChunkDisplayStyle(s.chunkDisplayStyle)
      if (typeof s.chunkPauseMs === 'number') setChunkPauseMs(s.chunkPauseMs)
      if (s.customChunkBreaks !== undefined) setCustomChunkBreaks(s.customChunkBreaks ?? null)
      if (typeof s.fontSize === 'number') setFontSize(s.fontSize)
      if (typeof s.lineHeight === 'number') setLineHeight(s.lineHeight)

      setProjectsOpen(false)
      synthAbortRef.current?.abort()
      audioSync.pause()

      // Check if cached audio file still exists on server (Render ephemeral /tmp may have reset)
      let audioStillExists = false
      if (proj.result?.audio_url) {
        if (result?.audio_url === proj.result.audio_url) {
          audioStillExists = true
        } else {
          try {
            const check = await fetch(apiUrl(proj.result.audio_url), { method: 'HEAD' })
            audioStillExists = check.ok
          } catch {
            audioStillExists = false
          }
        }
      }

      if (proj.result && audioStillExists) {
        setResult(proj.result)
        showToast(`Đã mở bài “${proj.title}”`)
      } else {
        setResult(null)
        showToast(`Đã mở bài “${proj.title}” — đang tạo lại âm thanh...`)
        setIsSynthesizing(true)
        try {
          const fresh = await synthesizePassage({
            text: proj.original_text,
            normalized_text: proj.normalized_text || null,
            voice: s.voice || selectedVoice,
            rate: typeof s.rate === 'number' ? s.rate : rate,
            final_consonant_mode: s.finalConsonantMode || 'off',
            enhance_stress: Boolean(s.enhanceStress),
            chunk_mode: Boolean(s.chunkMode),
            chunk_pause_ms: typeof s.chunkPauseMs === 'number' ? s.chunkPauseMs : 450,
            custom_chunk_breaks: s.customChunkBreaks ?? null,
          })
          setResult(fresh)
          upsertLocalProject({ ...proj, result: fresh, audio_key: fresh.audio_key })
        } finally {
          setIsSynthesizing(false)
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tải bài luyện đã lưu.')
    }
  }

  const handleRenameProject = async (id: string, title: string) => {
    renameLocalProject(id, title)
    try {
      if (!id.startsWith('local_')) {
        await renameProject(id, title)
      }
    } catch {
      // local rename already succeeded
    }
    await refreshProjects()
    showToast('Đã đổi tên bài luyện.')
  }

  const handleDeleteProject = async (id: string) => {
    deleteLocalProject(id)
    try {
      if (!id.startsWith('local_')) {
        await deleteProject(id)
      }
    } catch {
      // local delete already succeeded
    }
    if (activeProjectId === id) setActiveProjectId(null)
    await refreshProjects()
    showToast('Đã xoá bài luyện.')
  }

  // --- Global Keyboard Shortcuts ---
  const modalOpen = exportModalOpen || chunkEditorOpen || projectsOpen || shortcutsOpen
  useKeyboardShortcuts({
    enabled: !modalOpen,
    onTogglePlay: audioSync.togglePlay,
    onPrevSentence: () => audioSync.jumpSentence(-1),
    onNextSentence: () => audioSync.jumpSentence(1),
    onSpeedUp: () => handleRateChange(rate + 0.05),
    onSpeedDown: () => handleRateChange(rate - 0.05),
    onRepeatSentence: audioSync.replayCurrentSentence,
    onToggleIpa: () => setIpaMode((m) => (m === 'off' ? 'ruby' : 'off')),
    onToggleChunk: handleToggleChunkMode,
    onToggleHelp: () => setShortcutsOpen((o) => !o),
  })

  // --- Vietnamese Translation ---
  const fetchTranslationsIfNeeded = useCallback(
    async (res: SynthesizeResponse) => {
      if (translatedForKey === res.original_text && translations.length === res.sentences.length) {
        return
      }
      setIsTranslating(true)
      try {
        const resp = await translateSentences(res.sentences.map((s) => s.text))
        setTranslations(resp.translations)
        setTranslatedForKey(res.original_text)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Không thể dịch đoạn văn sang tiếng Việt.')
      } finally {
        setIsTranslating(false)
      }
    },
    [translatedForKey, translations.length],
  )

  useEffect(() => {
    if (showVietnamese && result) {
      void fetchTranslationsIfNeeded(result)
    }
  }, [showVietnamese, result, fetchTranslationsIfNeeded])

  // --- Single-word click-to-read & pronunciation coach ---
  const playWordClip = useCallback(
    (url: string) => {
      audioSync.pause()
      if (!wordAudioRef.current) wordAudioRef.current = new Audio()
      const audio = wordAudioRef.current
      audio.onended = null
      audio.onerror = null
      audio.pause()
      audio.src = apiUrl(url)
      void audio.play().catch(() => {})
    },
    [audioSync.pause],
  )

  const openWordPractice = useCallback(
    async (
      rawWord: string,
      opts?: { wordIndex?: number | null; targetRate?: number; scrollIntoView?: boolean },
    ) => {
      audioSync.pause()
      const clean = rawWord.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9']+$/g, '') || rawWord
      if (!clean) return

      const targetRate = opts?.targetRate ?? 1.0
      const speedKey: 'normal' | 'slow' = targetRate < 0.85 ? 'slow' : 'normal'

      let resolvedIndex = opts?.wordIndex ?? null
      if (resolvedIndex === null && result) {
        const lowerClean = clean.toLowerCase()
        const match = result.words.find(
          (w) =>
            w.normalized.toLowerCase() === lowerClean ||
            w.display.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9']+$/g, '').toLowerCase() === lowerClean,
        )
        if (match) resolvedIndex = match.index
      }

      setPracticeTarget({ word: clean, wordIndex: resolvedIndex })
      if (opts?.scrollIntoView) {
        window.requestAnimationFrame(() => {
          practiceCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        })
      }

      const cacheKey = `${clean.toLowerCase()}|${selectedVoice}|${targetRate.toFixed(2)}`
      const cached = wordClipCacheRef.current.get(cacheKey)
      if (cached) {
        setActiveWordDrill(cached)
        setLoadingWord(null)
        setWordLoadingSpeed(null)
        playWordClip(cached.audio_url)
        return
      }

      wordDrillAbortRef.current?.abort()
      const controller = new AbortController()
      wordDrillAbortRef.current = controller
      setLoadingWord(clean)
      setWordLoadingSpeed(speedKey)
      try {
        const res = await synthesizeSingleWord(clean, selectedVoice, targetRate, controller.signal)
        if (wordDrillAbortRef.current !== controller) return
        wordClipCacheRef.current.set(cacheKey, res)
        setActiveWordDrill(res)
        playWordClip(res.audio_url)
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setErrorMsg(err instanceof Error ? err.message : `Không thể phát âm riêng từ "${clean}".`)
      } finally {
        if (wordDrillAbortRef.current === controller) {
          setLoadingWord(null)
          setWordLoadingSpeed(null)
        }
      }
    },
    [selectedVoice, result, playWordClip, audioSync.pause],
  )

  const handleSpeakWordToken = useCallback(
    (word: WordToken) => {
      void openWordPractice(word.display, { wordIndex: word.index, targetRate: 0.65 })
    },
    [openWordPractice],
  )

  const handleWordClick = useCallback(
    (idx: number) => {
      const token = result?.words[idx]
      if (!token) return
      void openWordPractice(token.display, { wordIndex: idx, targetRate: 1.0 })
    },
    [result, openWordPractice],
  )

  const handleLoadSample = useCallback(() => {
    handleTextChange(SAMPLE_PASSAGE)
  }, [handleTextChange])

  const handleToggleWordStress = useCallback(() => setShowWordStress((v) => !v), [])
  const handleToggleSentenceStress = useCallback(() => setShowSentenceStress((v) => !v), [])
  const handleToggleFinalConsonants = useCallback(() => setShowFinalConsonants((v) => !v), [])
  const handleToggleVietnamese = useCallback(() => setShowVietnamese((v) => !v), [])
  const handleOpenChunkEditor = useCallback(() => setChunkEditorOpen(true), [])
  const handleNormalizeClick = useCallback(() => void handleNormalize(), [handleNormalize])
  const handleSynthesizeClick = useCallback(() => void runSynthesize(), [runSynthesize])
  const handleDrillWordClick = useCallback(
    (w: string) => void openWordPractice(w, { targetRate: 0.65, scrollIntoView: true }),
    [openWordPractice],
  )
  const handlePracticeFromRecorder = useCallback(
    (w: string) => void openWordPractice(w, { targetRate: 1.0, scrollIntoView: true }),
    [openWordPractice],
  )
  const handlePlayPracticeNormal = useCallback(() => {
    if (!practiceTarget) return
    void openWordPractice(practiceTarget.word, {
      wordIndex: practiceTarget.wordIndex,
      targetRate: 1.0,
    })
  }, [practiceTarget, openWordPractice])
  const handlePlayPracticeSlow = useCallback(() => {
    if (!practiceTarget) return
    void openWordPractice(practiceTarget.word, {
      wordIndex: practiceTarget.wordIndex,
      targetRate: 0.65,
    })
  }, [practiceTarget, openWordPractice])
  const handleContinueFromPractice = useCallback(() => {
    if (practiceTarget?.wordIndex === null || practiceTarget?.wordIndex === undefined) return
    wordAudioRef.current?.pause()
    audioSync.seekToWord(practiceTarget.wordIndex, true)
  }, [practiceTarget, audioSync.seekToWord])
  const handleWordMastered = useCallback(
    (w: string) => {
      const norm = w.toLowerCase().replace(/[^a-z0-9']/g, '')
      if (!norm) return
      setMasteredWords((prev) => {
        if (prev.has(norm)) return prev
        const next = new Set(prev)
        next.add(norm)
        return next
      })
      showToast(`Tuyệt vời! Bạn đã đọc chuẩn từ “${w}”`)
    },
    [showToast],
  )
  const handleClosePractice = useCallback(() => {
    wordAudioRef.current?.pause()
    setPracticeTarget(null)
    setActiveWordDrill(null)
  }, [])

  const waitingChunk =
    result && audioSync.waitingChunkIndex !== null
      ? result.chunks[audioSync.waitingChunkIndex] ?? null
      : null

  const handlePlayReference = useCallback(() => {
    if (waitingChunk) audioSync.replayWaitingChunk()
    else audioSync.playCurrentSentenceOnce()
  }, [waitingChunk, audioSync.replayWaitingChunk, audioSync.playCurrentSentenceOnce])

  const activeBg = getBackgroundPreset(backgroundId)
  const practiceWordNorm = practiceTarget
    ? practiceTarget.word.toLowerCase().replace(/[^a-z0-9']/g, '')
    : ''
  const defaultVideoBgPreset: VideoBgPreset | null =
    backgroundId === 'none' ? null : backgroundId

  return (
    <div className="relative flex min-h-screen flex-col">
      {/* Gentle Pastel Watercolor Workspace Background + Adaptive Readability Veil */}
      {activeBg.imageUrl && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div
            className="h-full w-full bg-cover bg-center bg-no-repeat transition-opacity duration-500"
            style={{ backgroundImage: `url(${activeBg.imageUrl})` }}
          />
          <div className="absolute inset-0 bg-white/58 backdrop-blur-[2px] dark:bg-[#0B0F19]/72" />
        </div>
      )}

      <Header
        darkMode={darkMode}
        backgroundId={backgroundId}
        savedCount={projects.length}
        canExport={Boolean(result)}
        canSave={Boolean(text.trim())}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onBackgroundChange={setBackgroundId}
        onOpenProjects={() => setProjectsOpen(true)}
        onQuickSave={() => void handleSaveProject('')}
        onOpenExport={() => setExportModalOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <audio ref={audioSync.audioRef} src={result?.audio_url ? apiUrl(result.audio_url) : undefined} preload="auto" />

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4" />
          <span>{toastMsg}</span>
        </div>
      )}

      <main className="relative z-10 mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4 p-4 sm:p-6">
        {serverWaking && (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-800 dark:text-amber-200">
            <CloudSun className="h-4 w-4 shrink-0 animate-pulse text-amber-500" />
            <span>
              Máy chủ backend đang thức dậy (gói miễn phí mất khoảng 20–40 giây ở lần truy cập đầu tiên). Hệ thống sẽ tự kết nối lại...
            </span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              <span>{errorMsg}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {text.trim() && (
                <button
                  type="button"
                  onClick={() => void runSynthesize()}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-500"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Thử lại</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Đóng thông báo lỗi"
                className="rounded-md p-1 hover:bg-rose-500/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <div className="grid flex-1 grid-cols-1 items-start gap-5 lg:grid-cols-[400px_1fr]">
          <InputPanel
            text={text}
            onTextChange={handleTextChange}
            voices={voices}
            voicesLoading={voicesLoading}
            selectedVoice={selectedVoice}
            onSelectVoice={setSelectedVoice}
            normPreview={normPreview}
            editedNormalized={editedNormalized}
            onEditedNormalizedChange={setEditedNormalized}
            isNormalizing={isNormalizing}
            isSynthesizing={isSynthesizing}
            onNormalize={handleNormalizeClick}
            onSynthesize={handleSynthesizeClick}
            onPauseMainAudio={audioSync.pause}
          />

          <section className="flex min-w-0 flex-col gap-3">
            <div className="rounded-2xl border border-slate-200/90 bg-white/92 px-4 py-3 shadow-sm backdrop-blur-sm dark:border-slate-800/90 dark:bg-[#121826]/92">
              <SpeedControl
                rate={rate}
                onChange={handleRateChange}
                isSwitchingRate={isUpdatingAudio}
              />
            </div>

            <PracticeToolbar
              ipaMode={ipaMode}
              onIpaModeChange={setIpaMode}
              showWordStress={showWordStress}
              onToggleWordStress={handleToggleWordStress}
              showSentenceStress={showSentenceStress}
              onToggleSentenceStress={handleToggleSentenceStress}
              enhanceStress={enhanceStress}
              onToggleEnhanceStress={handleToggleEnhanceStress}
              showFinalConsonants={showFinalConsonants}
              onToggleFinalConsonants={handleToggleFinalConsonants}
              finalConsonantMode={finalConsonantMode}
              onFinalConsonantModeChange={handleFinalConsonantModeChange}
              chunkMode={chunkMode}
              onToggleChunkMode={handleToggleChunkMode}
              chunkDisplayStyle={chunkDisplayStyle}
              onChunkDisplayStyleChange={setChunkDisplayStyle}
              chunkPauseMs={chunkPauseMs}
              onChunkPauseMsChange={handleChunkPauseMsChange}
              canEditChunks={Boolean(result)}
              onOpenChunkEditor={handleOpenChunkEditor}
              showVietnamese={showVietnamese}
              isTranslating={isTranslating}
              onToggleVietnamese={handleToggleVietnamese}
            />

            <TeleprompterView
              result={result}
              activeWordIndex={audioSync.activeWordIndex}
              selectedWordIndex={practiceTarget?.wordIndex ?? null}
              waitingChunkIndex={audioSync.waitingChunkIndex}
              isPlaying={audioSync.isPlaying}
              fontSize={fontSize}
              lineHeight={lineHeight}
              ipaMode={ipaMode}
              showWordStress={showWordStress}
              showSentenceStress={showSentenceStress}
              showFinalConsonants={showFinalConsonants}
              chunkMode={chunkMode}
              chunkDisplayStyle={chunkDisplayStyle}
              showVietnamese={showVietnamese}
              translations={translations}
              isTranslating={isTranslating}
              onFontSizeChange={setFontSize}
              onLineHeightChange={setLineHeight}
              onWordClick={handleWordClick}
              onSpeakWord={handleSpeakWordToken}
              onLoadSample={handleLoadSample}
              onOpenChunkEditor={handleOpenChunkEditor}
            />

            {practiceTarget && (
              <div ref={practiceCardRef}>
                <WordPracticeCard
                  word={practiceTarget.word}
                  wordIndex={practiceTarget.wordIndex}
                  wordInfo={activeWordDrill}
                  loadingSpeed={wordLoadingSpeed}
                  isMastered={Boolean(practiceWordNorm && masteredWords.has(practiceWordNorm))}
                  onPlayNormal={handlePlayPracticeNormal}
                  onPlaySlow={handlePlayPracticeSlow}
                  onContinueFromHere={
                    practiceTarget.wordIndex !== null ? handleContinueFromPractice : undefined
                  }
                  onPauseMainAudio={audioSync.pause}
                  onWordMastered={handleWordMastered}
                  onClose={handleClosePractice}
                />
              </div>
            )}

            <ControlBar
              disabled={!result}
              isPlaying={audioSync.isPlaying}
              currentTimeMs={audioSync.currentTimeMs}
              durationMs={audioSync.durationMs}
              activeSentenceIndex={audioSync.activeSentenceIndex}
              totalSentences={result?.sentences.length ?? 0}
              loopSentence={audioSync.loopSentence}
              chunkStepMode={chunkStepMode}
              chunkWaitMode={chunkWaitMode}
              waitingChunk={waitingChunk}
              waitRemainingMs={audioSync.waitRemainingMs}
              waitTotalMs={audioSync.waitTotalMs}
              onTogglePlay={audioSync.togglePlay}
              onSeekMs={(ms) => audioSync.seekToMs(ms)}
              onPrevSentence={() => audioSync.jumpSentence(-1)}
              onNextSentence={() => audioSync.jumpSentence(1)}
              onReplaySentence={audioSync.replayCurrentSentence}
              onToggleLoopSentence={audioSync.toggleLoopSentence}
              onToggleChunkStepMode={() => {
                setChunkStepMode((v) => {
                  const next = !v
                  if (next && !chunkMode) setChunkMode(true)
                  return next
                })
              }}
              onChunkWaitModeChange={setChunkWaitMode}
              onAdvanceChunkWait={audioSync.advanceFromChunkWait}
              onReplayWaitingChunk={audioSync.replayWaitingChunk}
            />

            {result && (
              <ShadowRecorderPanel
                targetLabel={
                  waitingChunk
                    ? `Cụm ${waitingChunk.index + 1}`
                    : `Câu ${Math.min(audioSync.activeSentenceIndex + 1, result.sentences.length)}`
                }
                targetText={
                  waitingChunk
                    ? waitingChunk.text
                    : result.sentences[audioSync.activeSentenceIndex]?.text ?? result.original_text
                }
                masteredWords={masteredWords}
                onPracticeWord={handlePracticeFromRecorder}
                onPlayReference={handlePlayReference}
                onPauseMainAudio={audioSync.pause}
              />
            )}

            {result && (
              <FinalConsonantPanel
                items={result.final_consonant_summary}
                loadingWord={loadingWord}
                onDrillWord={handleDrillWordClick}
              />
            )}
          </section>
        </div>
      </main>

      <Suspense fallback={null}>
        {chunkEditorOpen && result && (
          <ChunkEditorModal
            words={result.words}
            chunks={result.chunks}
            audioUrl={result.audio_url ? apiUrl(result.audio_url) : null}
            chunkPauseMs={chunkPauseMs}
            onPauseMainAudio={audioSync.pause}
            onClose={() => setChunkEditorOpen(false)}
            onApplyInstant={handleApplyChunksInstant}
            onApplyWithAudio={handleApplyCustomChunks}
          />
        )}

        {exportModalOpen && result && (
          <ExportVideoModal
            result={result}
            editedNormalized={editedNormalized}
            customChunkBreaks={customChunkBreaks}
            finalConsonantMode={finalConsonantMode}
            enhanceStress={enhanceStress}
            chunkMode={chunkMode}
            chunkPauseMs={chunkPauseMs}
            chunkDisplayStyle={chunkDisplayStyle}
            showIpa={ipaMode !== 'off'}
            showFinalConsonants={showFinalConsonants}
            showSentenceStress={showSentenceStress}
            defaultBgPreset={defaultVideoBgPreset}
            onClose={() => setExportModalOpen(false)}
          />
        )}

        {projectsOpen && (
          <ProjectsSidebar
            open={projectsOpen}
            projects={projects}
            activeProjectId={activeProjectId}
            canSaveCurrent={Boolean(text.trim())}
            onClose={() => setProjectsOpen(false)}
            onSaveCurrent={handleSaveProject}
            onLoadProject={handleLoadProject}
            onRenameProject={handleRenameProject}
            onDeleteProject={handleDeleteProject}
          />
        )}

        {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}
      </Suspense>
    </div>
  )
}
