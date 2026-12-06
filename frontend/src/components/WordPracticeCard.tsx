import { memo, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Play,
  PlayCircle,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react'
import { scoreSingleWord } from '../api/client'
import type { ScoreWordResponse, SynthesizeWordResponse } from '../types'
import { fallbackScoreWord } from '../utils/wordScoreFallback'

interface SpeechAlternativeLike {
  transcript: string
}

interface SpeechResultLike {
  isFinal?: boolean
  length: number
  [index: number]: SpeechAlternativeLike | undefined
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechResultLike>
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

interface WordPracticeCardProps {
  word: string
  wordIndex: number | null
  wordInfo: SynthesizeWordResponse | null
  loadingSpeed: 'normal' | 'slow' | null
  isMastered: boolean
  onPlayNormal: () => void
  onPlaySlow: () => void
  onContinueFromHere?: () => void
  onPauseMainAudio: () => void
  onWordMastered: (word: string) => void
  onClose: () => void
}

export const WordPracticeCard = memo(function WordPracticeCard({
  word,
  wordIndex,
  wordInfo,
  loadingSpeed,
  isMastered,
  onPlayNormal,
  onPlaySlow,
  onContinueFromHere,
  onPauseMainAudio,
  onWordMastered,
  onClose,
}: WordPracticeCardProps) {
  const [isRecording, setIsRecording] = useState(false)
  const [isScoring, setIsScoring] = useState(false)
  const [level, setLevel] = useState(0)
  const [interimHeard, setInterimHeard] = useState('')
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null)
  const [isPlayingSelf, setIsPlayingSelf] = useState(false)
  const [scoreResult, setScoreResult] = useState<ScoreWordResponse | null>(null)
  const [attempts, setAttempts] = useState(0)
  const [micError, setMicError] = useState<string | null>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const meterRafRef = useRef<number | null>(null)
  const playbackRef = useRef<HTMLAudioElement | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const candidatesRef = useRef<string[]>([])
  const scoredThisRunRef = useRef(false)
  const recordedUrlRef = useRef<string | null>(null)
  const autoStopTimerRef = useRef<number | null>(null)
  const scoreAbortRef = useRef<AbortController | null>(null)

  recordedUrlRef.current = recordedUrl
  const hasSpeechApi = getSpeechRecognitionCtor() !== null

  const cleanupRecording = () => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current)
      autoStopTimerRef.current = null
    }
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current)
      meterRafRef.current = null
    }
    try {
      recognitionRef.current?.stop()
    } catch {
      // ignore stop errors
    }
    recognitionRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    setLevel(0)
  }

  // Reset per-word attempt state cleanly when switching to a different word
  useEffect(() => {
    cleanupRecording()
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop()
      } catch {
        // ignore
      }
    }
    playbackRef.current?.pause()
    scoreAbortRef.current?.abort()
    setIsRecording(false)
    setIsScoring(false)
    setIsPlayingSelf(false)
    setInterimHeard('')
    setScoreResult(null)
    setAttempts(0)
    setMicError(null)
    candidatesRef.current = []
    setRecordedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
  }, [word])

  // Unmount cleanup
  useEffect(() => {
    return () => {
      cleanupRecording()
      scoreAbortRef.current?.abort()
      playbackRef.current?.pause()
      if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current)
    }
  }, [])

  const submitScore = async (candidates: string[]) => {
    if (scoredThisRunRef.current) return
    scoredThisRunRef.current = true
    setIsScoring(true)
    setAttempts((n) => n + 1)
    scoreAbortRef.current?.abort()
    const controller = new AbortController()
    scoreAbortRef.current = controller

    try {
      const res = await scoreSingleWord(word, candidates, controller.signal)
      if (scoreAbortRef.current !== controller) return
      setScoreResult(res)
      if (res.passed) onWordMastered(word)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      const localRes = fallbackScoreWord(
        word,
        candidates,
        wordInfo?.ipa ?? '',
        wordInfo?.final_consonant ?? null,
      )
      setScoreResult(localRes)
      if (localRes.passed) onWordMastered(word)
    } finally {
      if (scoreAbortRef.current === controller) {
        setIsScoring(false)
      }
    }
  }

  const finishRecording = (shouldScore: boolean) => {
    setIsRecording(false)
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop()
      } catch {
        // ignore
      }
    }
    cleanupRecording()
    if (shouldScore && hasSpeechApi) {
      void submitScore(candidatesRef.current)
    }
  }

  const startWordRecording = async () => {
    setMicError(null)
    setScoreResult(null)
    setInterimHeard('')
    candidatesRef.current = []
    scoredThisRunRef.current = false
    onPauseMainAudio()
    playbackRef.current?.pause()
    setIsPlayingSelf(false)

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Trình duyệt hiện tại không hỗ trợ ghi âm micro (yêu cầu HTTPS hoặc localhost).')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunksRef.current = []

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : ''
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      recorderRef.current = recorder

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data)
      }
      recorder.onstop = () => {
        if (chunksRef.current.length === 0) return
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        setRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev)
          return URL.createObjectURL(blob)
        })
      }

      // Live mic RMS level bar
      const ctx = new AudioContext()
      audioCtxRef.current = ctx
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      const dataArray = new Uint8Array(analyser.frequencyBinCount)
      const updateMeter = () => {
        analyser.getByteTimeDomainData(dataArray)
        let sum = 0
        for (let i = 0; i < dataArray.length; i++) {
          const v = (dataArray[i] - 128) / 128
          sum += v * v
        }
        const rms = Math.sqrt(sum / dataArray.length)
        setLevel(Math.min(100, Math.round(rms * 360)))
        meterRafRef.current = requestAnimationFrame(updateMeter)
      }
      meterRafRef.current = requestAnimationFrame(updateMeter)

      // Single-word speech recognition capturing top 5 alternatives
      const SR = getSpeechRecognitionCtor()
      if (SR) {
        try {
          const rec = new SR()
          rec.lang = 'en-US'
          rec.continuous = false
          rec.interimResults = true
          rec.maxAlternatives = 5
          rec.onresult = (event) => {
            const collected: string[] = []
            for (let i = 0; i < event.results.length; i++) {
              const resItem = event.results[i]
              for (let j = 0; j < resItem.length; j++) {
                const tr = resItem[j]?.transcript?.trim()
                if (tr && !collected.includes(tr)) collected.push(tr)
              }
            }
            candidatesRef.current = collected
            if (collected[0]) setInterimHeard(collected[0])
          }
          rec.onerror = (ev) => {
            if (ev?.error === 'not-allowed') {
              setMicError('Bạn chưa cấp quyền Micro cho trình duyệt.')
            }
          }
          rec.onend = () => {
            if (!scoredThisRunRef.current) {
              finishRecording(true)
            }
          }
          rec.start()
          recognitionRef.current = rec
        } catch {
          // fallback to pure recording
        }
      }

      recorder.start()
      setIsRecording(true)
      // Safety auto-stop after 5.5s for single-word recording
      autoStopTimerRef.current = window.setTimeout(() => {
        finishRecording(true)
      }, 5500)
    } catch {
      cleanupRecording()
      setMicError('Không thể truy cập micro. Hãy cấp quyền Micro cho trình duyệt rồi thử lại.')
    }
  }

  const togglePlaySelf = () => {
    if (!recordedUrl) return
    if (!playbackRef.current) playbackRef.current = new Audio()
    const audio = playbackRef.current
    if (isPlayingSelf) {
      audio.pause()
      setIsPlayingSelf(false)
      return
    }
    onPauseMainAudio()
    audio.src = recordedUrl
    audio.onended = () => setIsPlayingSelf(false)
    setIsPlayingSelf(true)
    void audio.play().catch(() => setIsPlayingSelf(false))
  }

  const fc = wordInfo?.final_consonant ?? null
  const scoreBadgeClass = scoreResult
    ? scoreResult.passed
      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      : scoreResult.score >= 65
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
        : 'border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300'
    : ''

  return (
    <div
      data-testid="word-practice-card"
      className="min-w-0 space-y-3 rounded-2xl border-2 border-indigo-500/45 bg-white/95 p-4 shadow-md backdrop-blur-md dark:border-indigo-400/45 dark:bg-[#121826]/95"
    >
      {/* Header Row: Word + IPA + Final Consonant + Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
              Luyện &amp; Chấm 1 từ
            </span>
            <h3 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {word}
            </h3>
            {wordInfo?.ipa && (
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-indigo-700 dark:bg-slate-800 dark:text-indigo-300">
                {wordInfo.ipa}
              </span>
            )}
            {fc?.suffix_ipa && (
              <span className="rounded-md border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">
                Đuôi -{fc.suffix_type} → {fc.suffix_ipa}
              </span>
            )}
            {fc?.is_cluster && fc.cluster_ipa && (
              <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                Cụm {fc.cluster_ipa}
              </span>
            )}
            {isMastered && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                <span>Đã chỉnh chuẩn</span>
              </span>
            )}
          </div>

          {wordInfo?.tip_vi && (
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              💡 {wordInfo.tip_vi}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {wordIndex !== null && onContinueFromHere && (
            <button
              type="button"
              onClick={onContinueFromHere}
              title="Nhảy và phát tiếp cả đoạn từ từ này"
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-500/20 dark:text-indigo-300"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>Phát tiếp từ đây</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thẻ luyện phát âm từ"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Action Controls: Normal 1.0x | Slow 0.65x | Record & Score | Play Self */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={loadingSpeed === 'normal'}
          onClick={onPlayNormal}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-500 disabled:opacity-60"
        >
          {loadingSpeed === 'normal' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
          <span>Nghe chuẩn (1.0x)</span>
        </button>

        <button
          type="button"
          disabled={loadingSpeed === 'slow'}
          onClick={onPlaySlow}
          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-500/20 disabled:opacity-60 dark:text-indigo-300"
        >
          {loadingSpeed === 'slow' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
          <span>Nghe chậm (0.65x)</span>
        </button>

        {isRecording ? (
          <button
            type="button"
            onClick={() => finishRecording(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-500"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>Dừng &amp; Chấm điểm</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={isScoring}
            onClick={() => void startWordRecording()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-500 disabled:opacity-60"
          >
            {isScoring ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
            <span>
              {isScoring
                ? 'Đang chấm...'
                : attempts > 0
                  ? 'Đọc lại để chấm'
                  : hasSpeechApi
                    ? 'Ghi âm & Chấm điểm'
                    : 'Ghi âm đối chiếu'}
            </span>
          </button>
        )}

        {recordedUrl && !isRecording && (
          <button
            type="button"
            onClick={togglePlaySelf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            {isPlayingSelf ? (
              <Square className="h-3 w-3 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span>{isPlayingSelf ? 'Dừng phát' : 'Nghe giọng mình'}</span>
          </button>
        )}
      </div>

      {/* Live Recording Meter */}
      {isRecording && (
        <div className="flex items-center gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs">
          <span className="inline-flex h-2 w-2 animate-ping rounded-full bg-rose-500" />
          <span className="font-medium text-rose-700 dark:text-rose-200">
            Hãy đọc rõ từ “{word}”...
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-rose-500/20">
            <div
              className="h-full rounded-full bg-rose-500 transition-all duration-75"
              style={{ width: `${Math.max(6, level)}%` }}
            />
          </div>
          {interimHeard && (
            <span className="max-w-[160px] truncate font-mono text-[11px] text-rose-800 dark:text-rose-200">
              “{interimHeard}”
            </span>
          )}
        </div>
      )}

      {!hasSpeechApi && !isRecording && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Trình duyệt này chưa hỗ trợ chấm điểm tự động (hỗ trợ tốt trên Chrome/Edge) — bạn vẫn có
          thể ghi âm &amp; nghe đối chiếu trực tiếp với giọng mẫu.
        </p>
      )}

      {micError && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <MicOff className="h-4 w-4 shrink-0" />
          <span>{micError}</span>
        </div>
      )}

      {/* Pronunciation Scoring Feedback */}
      {scoreResult && (
        <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-[#0B0F19]/65">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold ${scoreBadgeClass}`}
              >
                {scoreResult.passed ? (
                  <Award className="h-3.5 w-3.5" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" />
                )}
                <span>{scoreResult.score} / 100 điểm</span>
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {scoreResult.verdict_vi}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Lần thử #{attempts}
            </span>
          </div>

          {scoreResult.best_spoken && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-white/80 px-2.5 py-1.5 text-[11px] dark:bg-slate-900/60">
              <span>
                Mục tiêu:{' '}
                <strong className="text-slate-900 dark:text-white">{scoreResult.target_word}</strong>{' '}
                {scoreResult.target_ipa && (
                  <span className="font-mono text-indigo-600 dark:text-indigo-300">
                    {scoreResult.target_ipa}
                  </span>
                )}
              </span>
              <span>
                Máy nghe được:{' '}
                <strong
                  className={
                    scoreResult.passed
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-rose-600 dark:text-rose-300'
                  }
                >
                  “{scoreResult.best_spoken}”
                </strong>{' '}
                {scoreResult.spoken_ipa && (
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    {scoreResult.spoken_ipa}
                  </span>
                )}
              </span>
            </div>
          )}

          {scoreResult.issues_vi.length > 0 && (
            <ul className="space-y-1 text-slate-700 dark:text-slate-200">
              {scoreResult.issues_vi.map((issue, idx) => (
                <li key={idx} className="flex items-start gap-1.5 leading-relaxed">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{issue}</span>
                </li>
              ))}
            </ul>
          )}

          {!scoreResult.passed && (
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={onPlaySlow}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-300"
              >
                <Volume2 className="h-3 w-3" />
                <span>Nghe chậm lại</span>
              </button>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <button
                type="button"
                onClick={() => void startWordRecording()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-300"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Thử đọc lại ngay</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
})
