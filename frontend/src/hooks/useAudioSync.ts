import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChunkInfo, ChunkWaitMode, SentenceInfo, WordToken } from '../types'

export function findWordIndexAtTime(words: WordToken[], timeMs: number): number {
  if (words.length === 0) return -1
  if (timeMs < words[0].start_ms) return -1

  let lo = 0
  let hi = words.length - 1
  let best = 0

  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const w = words[mid]
    if (timeMs < w.start_ms) {
      hi = mid - 1
    } else if (timeMs > w.end_ms) {
      best = mid
      lo = mid + 1
    } else {
      return mid
    }
  }
  return best
}

interface PendingSwap {
  targetMs: number
  shouldPlay: boolean
}

export function useAudioSync(
  audioUrl: string | null,
  words: WordToken[],
  sentences: SentenceInfo[],
  chunks: ChunkInfo[],
  fallbackDurationMs: number,
  chunkStepMode: boolean,
  chunkWaitMode: ChunkWaitMode,
) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const waitRafRef = useRef<number | null>(null)
  const pendingSwapRef = useRef<PendingSwap | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTimeMs, setCurrentTimeMs] = useState(0)
  const [durationMs, setDurationMs] = useState(fallbackDurationMs)
  const [activeWordIndex, setActiveWordIndex] = useState(-1)
  const [loopSentence, setLoopSentence] = useState(false)

  // Chunk-by-chunk shadowing wait state
  const [waitingChunkIndex, setWaitingChunkIndex] = useState<number | null>(null)
  const [waitRemainingMs, setWaitRemainingMs] = useState(0)
  const [waitTotalMs, setWaitTotalMs] = useState(0)

  const wordsRef = useRef(words)
  const sentencesRef = useRef(sentences)
  const chunksRef = useRef(chunks)
  const loopSentenceRef = useRef(loopSentence)
  const lockedSentenceRef = useRef<number | null>(null)
  const activeWordRef = useRef(activeWordIndex)
  const chunkStepModeRef = useRef(chunkStepMode)
  const chunkWaitModeRef = useRef(chunkWaitMode)
  const activeChunkTargetRef = useRef<number>(0)
  const waitingChunkRef = useRef<number | null>(null)
  const stopAtMsRef = useRef<number | null>(null)
  const fallbackDurationRef = useRef<number>(fallbackDurationMs)
  const lastReportedTimeMsRef = useRef<number>(-1000)

  wordsRef.current = words
  sentencesRef.current = sentences
  chunksRef.current = chunks
  loopSentenceRef.current = loopSentence
  activeWordRef.current = activeWordIndex
  chunkStepModeRef.current = chunkStepMode
  chunkWaitModeRef.current = chunkWaitMode
  waitingChunkRef.current = waitingChunkIndex
  fallbackDurationRef.current = fallbackDurationMs

  useEffect(() => {
    setDurationMs(fallbackDurationMs)
  }, [fallbackDurationMs])

  const activeSentenceIndex =
    activeWordIndex >= 0 && activeWordIndex < words.length
      ? words[activeWordIndex].sentence_index
      : 0

  const activeChunkIndex =
    activeWordIndex >= 0 && activeWordIndex < words.length
      ? words[activeWordIndex].chunk_index
      : 0

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const clearChunkWait = useCallback(() => {
    if (waitRafRef.current !== null) {
      cancelAnimationFrame(waitRafRef.current)
      waitRafRef.current = null
    }
    waitingChunkRef.current = null
    setWaitingChunkIndex(null)
    setWaitRemainingMs(0)
    setWaitTotalMs(0)
  }, [])

  const playChunkAt = useCallback(
    (chunkIdx: number) => {
      const audio = audioRef.current
      const targetChunk = chunksRef.current[chunkIdx]
      if (!audio || !targetChunk) {
        clearChunkWait()
        return
      }
      clearChunkWait()
      stopAtMsRef.current = null
      activeChunkTargetRef.current = chunkIdx
      lockedSentenceRef.current = targetChunk.sentence_index
      audio.currentTime = targetChunk.start_ms / 1000
      lastReportedTimeMsRef.current = targetChunk.start_ms
      setCurrentTimeMs(targetChunk.start_ms)
      activeWordRef.current = targetChunk.start_word_idx
      setActiveWordIndex(targetChunk.start_word_idx)
      void audio.play().catch(() => setIsPlaying(false))
    },
    [clearChunkWait],
  )

  const startChunkWait = useCallback(
    (chunkIdx: number) => {
      const audio = audioRef.current
      const chunk = chunksRef.current[chunkIdx]
      if (!audio || !chunk) return

      audio.pause()
      stopRaf()
      waitingChunkRef.current = chunkIdx
      setWaitingChunkIndex(chunkIdx)

      if (chunkWaitModeRef.current === 'auto') {
        const chunkDur = Math.max(400, chunk.end_ms - chunk.start_ms)
        const totalWait = Math.max(1200, Math.round(chunkDur * 1.5))
        setWaitTotalMs(totalWait)
        setWaitRemainingMs(totalWait)
        const deadline = performance.now() + totalWait

        const waitTick = () => {
          if (waitingChunkRef.current !== chunkIdx) return
          const rem = Math.max(0, Math.round(deadline - performance.now()))
          setWaitRemainingMs(rem)
          if (rem <= 0) {
            if (chunkIdx + 1 < chunksRef.current.length) {
              playChunkAt(chunkIdx + 1)
            } else {
              clearChunkWait()
            }
            return
          }
          waitRafRef.current = requestAnimationFrame(waitTick)
        }
        waitRafRef.current = requestAnimationFrame(waitTick)
      } else {
        setWaitTotalMs(0)
        setWaitRemainingMs(0)
      }
    },
    [clearChunkWait, playChunkAt, stopRaf],
  )

  const tick = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return

    const ms = Math.round(audio.currentTime * 1000)

    // One-shot reference sentence preview stop boundary (e.g. "Nghe mẫu" in ShadowRecorderPanel)
    if (stopAtMsRef.current !== null && ms >= stopAtMsRef.current) {
      const stopTarget = stopAtMsRef.current
      stopAtMsRef.current = null
      audio.pause()
      stopRaf()
      lastReportedTimeMsRef.current = stopTarget
      setCurrentTimeMs(Math.min(stopTarget, durationMs || stopTarget))
      setIsPlaying(false)
      return
    }

    // Chunk-by-chunk shadowing pause right at end of current chunk
    if (chunkStepModeRef.current && chunksRef.current.length > 0 && waitingChunkRef.current === null) {
      const targetChunk = chunksRef.current[activeChunkTargetRef.current]
      if (targetChunk && ms >= targetChunk.end_ms + 25) {
        setCurrentTimeMs(targetChunk.end_ms)
        activeWordRef.current = targetChunk.end_word_idx
        setActiveWordIndex(targetChunk.end_word_idx)
        startChunkWait(targetChunk.index)
        return
      }
    }

    // Sentence loop mode
    if (loopSentenceRef.current && sentencesRef.current.length > 0) {
      const targetSentIdx = lockedSentenceRef.current ?? 0
      const sent = sentencesRef.current[targetSentIdx]
      if (sent && ms >= sent.end_ms + 35) {
        audio.currentTime = sent.start_ms / 1000
        setCurrentTimeMs(sent.start_ms)
        setActiveWordIndex(sent.start_word_idx)
        rafRef.current = requestAnimationFrame(tick)
        return
      }
    }

    // Throttle scrubber time state (~8Hz) while keeping word highlight & loop checks at full 60fps
    if (Math.abs(ms - lastReportedTimeMsRef.current) >= 120) {
      lastReportedTimeMsRef.current = ms
      setCurrentTimeMs(ms)
    }
    const idx = findWordIndexAtTime(wordsRef.current, ms)
    if (idx !== activeWordRef.current) {
      activeWordRef.current = idx
      setActiveWordIndex(idx)
    }

    if (!audio.paused && !audio.ended) {
      rafRef.current = requestAnimationFrame(tick)
    }
  }, [startChunkWait, stopRaf, durationMs])

  const startRaf = useCallback(() => {
    stopRaf()
    rafRef.current = requestAnimationFrame(tick)
  }, [stopRaf, tick])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const onPlay = () => {
      setIsPlaying(true)
      startRaf()
    }
    const onPause = () => {
      stopAtMsRef.current = null
      setIsPlaying(false)
      stopRaf()
    }
    const onEnded = () => {
      stopAtMsRef.current = null
      if (chunkStepModeRef.current && chunksRef.current.length > 0) {
        const lastIdx = chunksRef.current.length - 1
        if (waitingChunkRef.current === null && activeChunkTargetRef.current === lastIdx) {
          startChunkWait(lastIdx)
          return
        }
      }
      if (loopSentenceRef.current && sentencesRef.current.length > 0) {
        const idx = lockedSentenceRef.current ?? sentencesRef.current.length - 1
        const sent = sentencesRef.current[idx]
        if (sent) {
          audio.currentTime = sent.start_ms / 1000
          void audio.play()
          return
        }
      }
      setIsPlaying(false)
      stopRaf()
    }
    const onLoadedMetadata = () => {
      const realDurationMs =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.round(audio.duration * 1000)
          : fallbackDurationRef.current
      if (realDurationMs > 0) {
        setDurationMs(realDurationMs)
      }
      const swap = pendingSwapRef.current
      if (swap) {
        pendingSwapRef.current = null
        const maxSeekMs = realDurationMs > 50 ? realDurationMs - 50 : realDurationMs
        const clampedMs = Math.max(0, Math.min(swap.targetMs, maxSeekMs))
        audio.currentTime = clampedMs / 1000
        lastReportedTimeMsRef.current = clampedMs
        setCurrentTimeMs(clampedMs)
        const wIdx = findWordIndexAtTime(wordsRef.current, clampedMs)
        activeWordRef.current = wIdx
        setActiveWordIndex(wIdx)
        if (wIdx >= 0 && wordsRef.current[wIdx]) {
          activeChunkTargetRef.current = wordsRef.current[wIdx].chunk_index
        }
        if (swap.shouldPlay) {
          void audio.play().catch(() => setIsPlaying(false))
        }
      }
    }

    audio.addEventListener('play', onPlay)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('loadedmetadata', onLoadedMetadata)

    return () => {
      stopRaf()
      clearChunkWait()
      audio.removeEventListener('play', onPlay)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('loadedmetadata', onLoadedMetadata)
    }
  }, [startRaf, stopRaf, clearChunkWait, startChunkWait])

  useEffect(() => {
    clearChunkWait()
    stopAtMsRef.current = null
    if (!audioUrl) {
      setIsPlaying(false)
      setCurrentTimeMs(0)
      setActiveWordIndex(-1)
      return
    }
    if (!pendingSwapRef.current) {
      setIsPlaying(false)
      setCurrentTimeMs(0)
      setActiveWordIndex(-1)
      lockedSentenceRef.current = 0
      activeChunkTargetRef.current = 0
    }
  }, [audioUrl, clearChunkWait])

  // Clear wait overlay if user turns off chunk step mode
  useEffect(() => {
    if (!chunkStepMode) clearChunkWait()
  }, [chunkStepMode, clearChunkWait])

  const pause = useCallback(() => {
    clearChunkWait()
    stopAtMsRef.current = null
    const audio = audioRef.current
    if (audio && !audio.paused) {
      audio.pause()
    }
  }, [clearChunkWait])

  const seekToMs = useCallback(
    (ms: number, autoPlay?: boolean) => {
      const audio = audioRef.current
      if (!audio) return
      clearChunkWait()
      stopAtMsRef.current = null
      const clamped = Math.max(0, Math.min(ms, durationMs || ms))
      audio.currentTime = clamped / 1000
      lastReportedTimeMsRef.current = clamped
      setCurrentTimeMs(clamped)
      const idx = findWordIndexAtTime(wordsRef.current, clamped)
      activeWordRef.current = idx
      setActiveWordIndex(idx)
      if (idx >= 0 && wordsRef.current[idx]) {
        lockedSentenceRef.current = wordsRef.current[idx].sentence_index
        activeChunkTargetRef.current = wordsRef.current[idx].chunk_index
      } else {
        activeChunkTargetRef.current = 0
      }
      if (autoPlay) {
        void audio.play().catch(() => setIsPlaying(false))
      }
    },
    [durationMs, clearChunkWait],
  )

  const seekToWord = useCallback(
    (wordIdx: number, autoPlay = true) => {
      const w = wordsRef.current[wordIdx]
      if (!w) return
      lockedSentenceRef.current = w.sentence_index
      activeChunkTargetRef.current = w.chunk_index
      seekToMs(w.start_ms, autoPlay)
    },
    [seekToMs],
  )

  const advanceFromChunkWait = useCallback(() => {
    const waiting = waitingChunkRef.current
    if (waiting === null) return
    if (waiting + 1 < chunksRef.current.length) {
      playChunkAt(waiting + 1)
    } else {
      clearChunkWait()
    }
  }, [playChunkAt, clearChunkWait])

  const replayWaitingChunk = useCallback(() => {
    const waiting = waitingChunkRef.current
    const idx = waiting !== null ? waiting : activeChunkTargetRef.current
    playChunkAt(idx)
  }, [playChunkAt])

  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (!audio || !audioUrl) return

    // Pressing Play / Space during chunk wait immediately advances to the next chunk
    if (waitingChunkRef.current !== null) {
      advanceFromChunkWait()
      return
    }

    stopAtMsRef.current = null
    if (audio.paused) {
      if (audio.ended) {
        audio.currentTime = 0
        activeChunkTargetRef.current = 0
      } else if (activeWordRef.current >= 0 && wordsRef.current[activeWordRef.current]) {
        activeChunkTargetRef.current = wordsRef.current[activeWordRef.current].chunk_index
      }
      void audio.play().catch(() => setIsPlaying(false))
    } else {
      audio.pause()
    }
  }, [audioUrl, advanceFromChunkWait])

  const jumpSentence = useCallback(
    (delta: number) => {
      if (sentencesRef.current.length === 0) return
      const audio = audioRef.current
      const wasPlaying = Boolean(audio && !audio.paused && !audio.ended)
      const curIdx =
        activeWordRef.current >= 0
          ? wordsRef.current[activeWordRef.current]?.sentence_index ?? 0
          : 0
      const nextIdx = Math.max(0, Math.min(sentencesRef.current.length - 1, curIdx + delta))
      const sent = sentencesRef.current[nextIdx]
      if (sent) {
        lockedSentenceRef.current = nextIdx
        const firstWord = wordsRef.current[sent.start_word_idx]
        if (firstWord) activeChunkTargetRef.current = firstWord.chunk_index
        seekToMs(sent.start_ms, wasPlaying)
        // Pin exact sentence start word even when jumping from paused/initial state
        activeWordRef.current = sent.start_word_idx
        setActiveWordIndex(sent.start_word_idx)
      }
    },
    [seekToMs],
  )

  const replayCurrentSentence = useCallback(() => {
    if (sentencesRef.current.length === 0) return
    const curIdx =
      activeWordRef.current >= 0
        ? wordsRef.current[activeWordRef.current]?.sentence_index ?? 0
        : 0
    const sent = sentencesRef.current[curIdx]
    if (sent) {
      lockedSentenceRef.current = curIdx
      const firstWord = wordsRef.current[sent.start_word_idx]
      if (firstWord) activeChunkTargetRef.current = firstWord.chunk_index
      seekToMs(sent.start_ms, true)
    }
  }, [seekToMs])

  const playCurrentSentenceOnce = useCallback(() => {
    const audio = audioRef.current
    if (!audio || sentencesRef.current.length === 0) return
    const curIdx =
      activeWordRef.current >= 0
        ? wordsRef.current[activeWordRef.current]?.sentence_index ?? 0
        : 0
    const sent = sentencesRef.current[curIdx]
    if (!sent) return
    clearChunkWait()
    lockedSentenceRef.current = curIdx
    const firstWord = wordsRef.current[sent.start_word_idx]
    if (firstWord) activeChunkTargetRef.current = firstWord.chunk_index
    const clampedStart = Math.max(0, Math.min(sent.start_ms, durationMs || sent.start_ms))
    audio.currentTime = clampedStart / 1000
    lastReportedTimeMsRef.current = clampedStart
    setCurrentTimeMs(clampedStart)
    activeWordRef.current = sent.start_word_idx
    setActiveWordIndex(sent.start_word_idx)
    stopAtMsRef.current = sent.end_ms + 30
    void audio.play().catch(() => {
      stopAtMsRef.current = null
      setIsPlaying(false)
    })
  }, [clearChunkWait, durationMs])

  const toggleLoopSentence = useCallback(() => {
    setLoopSentence((prev) => {
      const next = !prev
      if (next) {
        const curIdx =
          activeWordRef.current >= 0
            ? wordsRef.current[activeWordRef.current]?.sentence_index ?? 0
            : 0
        lockedSentenceRef.current = curIdx
      }
      return next
    })
  }, [])

  const scheduleSwapAtWord = useCallback(
    (targetMs: number, shouldPlay: boolean, newAudioUrl?: string) => {
      const audio = audioRef.current
      // If the URL did not change and metadata is already ready, seek immediately without waiting for loadedmetadata
      if (
        audio &&
        newAudioUrl &&
        audioUrl === newAudioUrl &&
        audio.readyState >= 1
      ) {
        pendingSwapRef.current = null
        stopAtMsRef.current = null
        const realDurationMs =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? Math.round(audio.duration * 1000)
            : fallbackDurationRef.current
        const maxSeekMs = realDurationMs > 50 ? realDurationMs - 50 : realDurationMs
        const clampedMs = Math.max(0, Math.min(targetMs, maxSeekMs))
        audio.currentTime = clampedMs / 1000
        lastReportedTimeMsRef.current = clampedMs
        setCurrentTimeMs(clampedMs)
        const wIdx = findWordIndexAtTime(wordsRef.current, clampedMs)
        activeWordRef.current = wIdx
        setActiveWordIndex(wIdx)
        if (wIdx >= 0 && wordsRef.current[wIdx]) {
          activeChunkTargetRef.current = wordsRef.current[wIdx].chunk_index
        }
        if (shouldPlay) {
          void audio.play().catch(() => setIsPlaying(false))
        }
        return
      }
      pendingSwapRef.current = { targetMs, shouldPlay }
    },
    [audioUrl],
  )

  return {
    audioRef,
    isPlaying,
    currentTimeMs,
    durationMs,
    activeWordIndex,
    activeSentenceIndex,
    activeChunkIndex,
    activeWordRef,
    loopSentence,
    waitingChunkIndex,
    waitRemainingMs,
    waitTotalMs,
    pause,
    togglePlay,
    seekToMs,
    seekToWord,
    jumpSentence,
    replayCurrentSentence,
    playCurrentSentenceOnce,
    toggleLoopSentence,
    scheduleSwapAtWord,
    advanceFromChunkWait,
    replayWaitingChunk,
  }
}
