import { memo, useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  Download,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react'

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>
}

interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

function normalizeToken(w: string): string {
  return w.toLowerCase().replace(/[^a-z0-9']/g, '')
}

interface ShadowRecorderPanelProps {
  targetLabel: string
  targetText: string
  masteredWords?: Set<string>
  onPracticeWord?: (word: string) => void
  onPlayReference: () => void
  onPauseMainAudio?: () => void
}

export const ShadowRecorderPanel = memo(function ShadowRecorderPanel({
  targetLabel,
  targetText,
  masteredWords,
  onPracticeWord,
  onPlayReference,
  onPauseMainAudio,
}: ShadowRecorderPanelProps) {
  const [isRecording, setIsRecording] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [level, setLevel] = useState(0)
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null)
  const [isPlayingSelf, setIsPlayingSelf] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [micError, setMicError] = useState<string | null>(null)

  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const meterRafRef = useRef<number | null>(null)
  const timerRef = useRef<number | null>(null)
  const playbackRef = useRef<HTMLAudioElement | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const recordedUrlRef = useRef<string | null>(null)
  const isRecordingRef = useRef(false)

  recordedUrlRef.current = recordedUrl
  isRecordingRef.current = isRecording

  const hasSpeechApi = typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null

  const cleanupRecordingHandles = () => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current)
      meterRafRef.current = null
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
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

  // Clear stale recognized transcript when user switches to a different sentence/chunk
  useEffect(() => {
    if (!isRecordingRef.current) {
      setTranscript('')
    }
  }, [targetText])

  // Clean up handles and blob URL strictly on component unmount
  useEffect(() => {
    return () => {
      cleanupRecordingHandles()
      playbackRef.current?.pause()
      if (recordedUrlRef.current) URL.revokeObjectURL(recordedUrlRef.current)
    }
  }, [])

  const startRecording = async () => {
    setMicError(null)
    setTranscript('')
    onPauseMainAudio?.()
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
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        setRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev)
          return URL.createObjectURL(blob)
        })
      }

      // Live audio level meter via Web Audio API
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
        setLevel(Math.min(100, Math.round(rms * 320)))
        meterRafRef.current = requestAnimationFrame(updateMeter)
      }
      meterRafRef.current = requestAnimationFrame(updateMeter)

      // Optional browser speech recognition for word-by-word shadowing check
      const SR = getSpeechRecognitionCtor()
      if (SR) {
        try {
          const rec = new SR()
          rec.lang = 'en-US'
          rec.continuous = true
          rec.interimResults = true
          rec.onresult = (event) => {
            const pieces: string[] = []
            for (let i = 0; i < event.results.length; i++) {
              pieces.push(event.results[i][0]?.transcript ?? '')
            }
            setTranscript(pieces.join(' ').trim())
          }
          rec.onerror = () => {}
          rec.start()
          recognitionRef.current = rec
        } catch {
          // ignore speech API init issues
        }
      }

      recorder.start()
      setIsRecording(true)
      setElapsedSec(0)
      timerRef.current = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    } catch {
      cleanupRecordingHandles()
      setMicError('Không thể truy cập micro. Hãy cấp quyền Micro cho trình duyệt rồi thử lại.')
    }
  }

  const stopRecording = () => {
    setIsRecording(false)
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
    cleanupRecordingHandles()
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
    onPauseMainAudio?.()
    audio.src = recordedUrl
    audio.onended = () => setIsPlayingSelf(false)
    setIsPlayingSelf(true)
    void audio.play().catch(() => setIsPlayingSelf(false))
  }

  // Word-by-word comparison against targetText
  const targetWords = targetText.split(/\s+/).filter(Boolean)
  const spokenSet = new Set(
    transcript
      .split(/\s+/)
      .map(normalizeToken)
      .filter(Boolean),
  )
  const matchedCount = targetWords.filter((w) => {
    const norm = normalizeToken(w)
    return spokenSet.has(norm) || Boolean(masteredWords?.has(norm))
  }).length
  const matchPercent =
    transcript && targetWords.length > 0 ? Math.round((matchedCount / targetWords.length) * 100) : null

  return (
    <div className="min-w-0 space-y-3 overflow-hidden rounded-2xl border border-slate-200/90 bg-white/92 p-4 shadow-sm backdrop-blur-sm dark:border-slate-800/90 dark:bg-[#121826]/92">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
            <Mic className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Phòng thu Shadowing · So sánh giọng mẫu &amp; giọng bạn
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Đang luyện: <strong className="text-slate-700 dark:text-slate-200">{targetLabel}</strong>
              {hasSpeechApi ? ' · Có kiểm tra khớp từ tự động' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPlayReference}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Volume2 className="h-3.5 w-3.5 text-indigo-500" />
            <span>Nghe mẫu</span>
          </button>

          {isRecording ? (
            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-500"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Dừng thu ({elapsedSec}s)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-rose-500"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>{recordedUrl ? 'Thu lại' : 'Bắt đầu ghi âm'}</span>
            </button>
          )}

          {recordedUrl && !isRecording && (
            <>
              <button
                type="button"
                onClick={togglePlaySelf}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                {isPlayingSelf ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                <span>{isPlayingSelf ? 'Dừng phát' : 'Nghe giọng mình'}</span>
              </button>

              <a
                href={recordedUrl}
                download="shadowspeak-recording.webm"
                title="Tải file ghi âm của bạn"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
              </a>
            </>
          )}
        </div>
      </div>

      {/* Live Mic Level Meter while recording */}
      {isRecording && (
        <div className="flex items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs">
          <span className="inline-flex h-2 w-2 animate-ping rounded-full bg-rose-500" />
          <span className="font-medium text-rose-700 dark:text-rose-200">Đang ghi âm...</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-rose-500/20">
            <div
              className="h-full rounded-full bg-rose-500 transition-all duration-75"
              style={{ width: `${Math.max(4, level)}%` }}
            />
          </div>
        </div>
      )}

      {micError && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <MicOff className="h-4 w-4 shrink-0" />
          <span>{micError}</span>
        </div>
      )}

      {/* Target Sentence + Speech Recognition Word-Match Feedback */}
      {targetText && (
        <div className="min-w-0 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#0B0F19]/60">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Nội dung mục tiêu:</span>
            {matchPercent !== null && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Khớp {matchPercent}% ({matchedCount}/{targetWords.length} từ)
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-x-1.5 gap-y-1.5 break-words text-sm leading-relaxed">
            {targetWords.map((w, idx) => {
              const norm = normalizeToken(w)
              const isMastered = Boolean(norm && masteredWords?.has(norm))
              const matched = isMastered
                ? true
                : transcript
                  ? spokenSet.has(norm)
                  : null
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onPracticeWord?.(w)}
                  title={
                    matched === false
                      ? `Từ "${w}" chưa khớp — bấm để luyện & chấm phát âm riêng từ này`
                      : `Bấm để nghe & chấm phát âm riêng từ "${w}"`
                  }
                  className={`inline-flex cursor-pointer items-center gap-0.5 rounded px-1 py-0.5 transition focus:outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                    matched === true
                      ? 'bg-emerald-500/15 font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
                      : matched === false
                        ? 'bg-rose-500/15 font-semibold text-rose-700 underline decoration-rose-400/70 decoration-dotted underline-offset-4 hover:bg-rose-500/25 dark:text-rose-300'
                        : 'text-slate-800 hover:bg-indigo-500/10 hover:text-indigo-700 dark:text-slate-200 dark:hover:text-indigo-300'
                  }`}
                >
                  <span>{w}</span>
                  {isMastered && (
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">✓</span>
                  )}
                </button>
              )
            })}
          </div>
          {onPracticeWord && (
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Mẹo: Bấm vào bất kỳ từ nào{transcript ? ' (nhất là từ đỏ)' : ''} để mở thẻ nghe &amp; chấm phát âm riêng từng từ.
            </p>
          )}

          {transcript && (
            <div className="mt-2 flex items-start justify-between gap-3 border-t border-slate-200/70 pt-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <div className="max-h-28 min-w-0 flex-1 overflow-y-auto pr-1 whitespace-normal break-words leading-relaxed">
                <span>Nhận diện bạn vừa đọc: </span>
                <em className="text-slate-700 dark:text-slate-200">“{transcript}”</em>
              </div>
              <button
                type="button"
                onClick={() => setTranscript('')}
                className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11px] hover:text-indigo-500"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Xoá</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
})
