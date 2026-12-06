import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ALargeSmall,
  AlignJustify,
  Crosshair,
  Database,
  Radio,
  Scissors,
  Sparkles,
} from 'lucide-react'
import type { ChunkDisplayStyle, IpaDisplayMode, SynthesizeResponse, WordToken } from '../types'
import { WordTokenSpan } from './WordTokenSpan'

interface TeleprompterViewProps {
  result: SynthesizeResponse | null
  activeWordIndex: number
  selectedWordIndex?: number | null
  waitingChunkIndex: number | null
  isPlaying: boolean
  fontSize: number
  lineHeight: number
  ipaMode: IpaDisplayMode
  showWordStress: boolean
  showSentenceStress: boolean
  showFinalConsonants: boolean
  chunkMode: boolean
  chunkDisplayStyle: ChunkDisplayStyle
  showVietnamese: boolean
  translations: string[]
  isTranslating: boolean
  onFontSizeChange: (size: number) => void
  onLineHeightChange: (lh: number) => void
  onWordClick: (wordIndex: number) => void
  onSpeakWord: (word: WordToken) => void
  onLoadSample: () => void
  onOpenChunkEditor: () => void
}

interface SentenceBlock {
  sentenceIndex: number
  words: WordToken[]
  chunkGroups: { chunkIndex: number; words: WordToken[] }[]
  sentIpa: string
  paragraphBreakAfter: boolean
}

function groupWordsByChunk(words: WordToken[]): { chunkIndex: number; words: WordToken[] }[] {
  const groups: { chunkIndex: number; words: WordToken[] }[] = []
  for (const w of words) {
    const prev = groups[groups.length - 1]
    if (prev && prev.chunkIndex === w.chunk_index) {
      prev.words.push(w)
    } else {
      groups.push({ chunkIndex: w.chunk_index, words: [w] })
    }
  }
  return groups
}

export const TeleprompterView = memo(function TeleprompterView({
  result,
  activeWordIndex,
  selectedWordIndex = null,
  waitingChunkIndex,
  isPlaying,
  fontSize,
  lineHeight,
  ipaMode,
  showWordStress,
  showSentenceStress,
  showFinalConsonants,
  chunkMode,
  chunkDisplayStyle,
  showVietnamese,
  translations,
  isTranslating,
  onFontSizeChange,
  onLineHeightChange,
  onWordClick,
  onSpeakWord,
  onLoadSample,
  onOpenChunkEditor,
}: TeleprompterViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const wordRefs = useRef<Map<number, HTMLSpanElement>>(new Map())
  const lastAutoScrollTargetRef = useRef<number>(-1)
  const userScrolledUntilRef = useRef<number>(0)
  const [showFollowBtn, setShowFollowBtn] = useState(false)

  const registerWordRef = useCallback((wordIndex: number, node: HTMLSpanElement | null) => {
    if (node) wordRefs.current.set(wordIndex, node)
    else wordRefs.current.delete(wordIndex)
  }, [])

  const sentenceBlocks = useMemo<SentenceBlock[]>(() => {
    if (!result) return []
    const rawBlocks: { sentenceIndex: number; words: WordToken[]; paragraphBreakAfter: boolean }[] = []
    let current: { sentenceIndex: number; words: WordToken[]; paragraphBreakAfter: boolean } | null = null

    for (const w of result.words) {
      if (!current || current.sentenceIndex !== w.sentence_index) {
        current = {
          sentenceIndex: w.sentence_index,
          words: [],
          paragraphBreakAfter: false,
        }
        rawBlocks.push(current)
      }
      current.words.push(w)
      if (w.paragraph_break_after) {
        current.paragraphBreakAfter = true
      }
    }
    return rawBlocks.map((b) => ({
      ...b,
      chunkGroups: groupWordsByChunk(b.words),
      sentIpa: b.words
        .map((w) => w.ipa?.replace(/^\/|\/$/g, '') ?? '')
        .filter(Boolean)
        .join(' '),
    }))
  }, [result])

  const paragraphGroups = useMemo(() => {
    const paras: { words: WordToken[]; chunkGroups: { chunkIndex: number; words: WordToken[] }[] }[] = []
    let buf: WordToken[] = []
    for (const block of sentenceBlocks) {
      buf.push(...block.words)
      if (block.paragraphBreakAfter) {
        paras.push({ words: buf, chunkGroups: groupWordsByChunk(buf) })
        buf = []
      }
    }
    if (buf.length > 0) {
      paras.push({ words: buf, chunkGroups: groupWordsByChunk(buf) })
    }
    return paras
  }, [sentenceBlocks])

  const scrollToWord = (wordIndex: number, force = false) => {
    const container = scrollContainerRef.current
    const el = wordRefs.current.get(wordIndex)
    if (!container || !el) return

    if (!force && Date.now() < userScrolledUntilRef.current) return

    const containerRect = container.getBoundingClientRect()
    const elRect = el.getBoundingClientRect()
    const elOffsetInScroll = elRect.top - containerRect.top + container.scrollTop
    const targetScrollTop = Math.max(0, elOffsetInScroll - container.clientHeight / 3)

    if (!force && Math.abs(targetScrollTop - lastAutoScrollTargetRef.current) < 8) {
      return
    }
    lastAutoScrollTargetRef.current = targetScrollTop
    container.scrollTo({
      top: targetScrollTop,
      behavior: 'smooth',
    })
  }

  useEffect(() => {
    if (activeWordIndex >= 0) {
      scrollToWord(activeWordIndex)
    }
  }, [activeWordIndex, fontSize, lineHeight, ipaMode, showVietnamese, chunkMode])

  const handleUserScrollIntent = () => {
    if (!isPlaying) return
    userScrolledUntilRef.current = Date.now() + 4500
    setShowFollowBtn(true)
  }

  const handleSnapBack = () => {
    userScrolledUntilRef.current = 0
    setShowFollowBtn(false)
    if (activeWordIndex >= 0) {
      scrollToWord(activeWordIndex, true)
    }
  }

  const renderWordList = (
    wordList: WordToken[],
    precomputedChunks: { chunkIndex: number; words: WordToken[] }[],
  ) => {
    if (!chunkMode) {
      return wordList.map((word) => (
        <WordTokenSpan
          key={word.index}
          word={word}
          isActive={word.index === activeWordIndex}
          isPast={activeWordIndex >= 0 && word.index < activeWordIndex}
          isSelected={word.index === selectedWordIndex}
          ipaMode={ipaMode}
          showWordStress={showWordStress}
          showSentenceStress={showSentenceStress}
          showFinalConsonants={showFinalConsonants}
          registerWordRef={registerWordRef}
          onWordClick={onWordClick}
          onSpeakWord={onSpeakWord}
        />
      ))
    }

    return precomputedChunks.map((cg, localIdx) => {
      const isWaiting = waitingChunkIndex === cg.chunkIndex
      const tintClass =
        chunkDisplayStyle === 'tint'
          ? isWaiting
            ? 'rounded-xl bg-sky-500/20 px-2 py-0.5 ring-2 ring-sky-400/80'
            : cg.chunkIndex % 2 === 0
              ? 'rounded-xl bg-sky-500/10 px-1.5 py-0.5 dark:bg-sky-400/10'
              : 'rounded-xl bg-amber-500/10 px-1.5 py-0.5 dark:bg-amber-400/10'
          : isWaiting
            ? 'rounded-xl bg-sky-500/15 px-1.5 py-0.5 ring-2 ring-sky-400/70'
            : ''

      const isLastChunk = localIdx === precomputedChunks.length - 1
      return (
        <span
          key={cg.chunkIndex}
          className={`inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-2 ${tintClass}`}
        >
          {cg.words.map((word, wIdx) => {
            const showTrailingSlash =
              !isLastChunk && chunkDisplayStyle === 'slash' && wIdx === cg.words.length - 1
            return (
              <span key={word.index} className="inline-flex items-baseline">
                <WordTokenSpan
                  word={word}
                  isActive={word.index === activeWordIndex}
                  isPast={activeWordIndex >= 0 && word.index < activeWordIndex}
                  isSelected={word.index === selectedWordIndex}
                  ipaMode={ipaMode}
                  showWordStress={showWordStress}
                  showSentenceStress={showSentenceStress}
                  showFinalConsonants={showFinalConsonants}
                  registerWordRef={registerWordRef}
                  onWordClick={onWordClick}
                  onSpeakWord={onSpeakWord}
                />
                {showTrailingSlash && (
                  <span
                    aria-hidden="true"
                    className="ml-2 mr-0.5 select-none font-mono text-[0.75em] font-bold text-sky-500/80 dark:text-sky-400/80"
                  >
                    /
                  </span>
                )}
              </span>
            )
          })}
        </span>
      )
    })
  }

  if (!result) {
    return (
      <div className="flex min-h-[400px] flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/85 p-8 text-center backdrop-blur-sm dark:border-slate-800 dark:bg-[#121826]/85">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-500 dark:bg-indigo-400/15 dark:text-indigo-300">
          <Radio className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
          Sẵn sàng luyện Shadowing
        </h2>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          Dán một đoạn văn tiếng Anh ở khung bên trái, xem trước bước chuẩn hoá rồi bấm{' '}
          <strong className="text-slate-700 dark:text-slate-200">Tạo giọng đọc</strong>. Hỗ trợ
          IPA, trọng âm, tô màu âm cuối, tách cụm và xuất video YouTube.
        </p>
        <button
          type="button"
          onClick={onLoadSample}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500"
        >
          <Sparkles className="h-4 w-4" />
          <span>Thử ngay với đoạn văn mẫu 100 từ</span>
        </button>
      </div>
    )
  }

  const alignLabel =
    result.aligned_by === 'word_boundary'
      ? 'WordBoundary · Đồng bộ chuẩn từng từ'
      : result.aligned_by === 'forced_alignment'
        ? 'Whisper Forced Alignment'
        : 'Nội suy dự phòng'

  const useSentenceBlocks = ipaMode === 'sentence' || showVietnamese

  return (
    <div className="relative flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/92 shadow-sm backdrop-blur-sm dark:border-slate-800/90 dark:bg-[#121826]/92">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-4 py-2.5 text-xs dark:border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {alignLabel}
          </span>
          {result.cache_hit && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Database className="h-3 w-3" />
              Cache
            </span>
          )}
          <span className="text-slate-400 dark:text-slate-500">
            {result.words.length} từ · {result.sentences.length} câu · {result.chunks.length} cụm
          </span>
          <button
            type="button"
            onClick={onOpenChunkEditor}
            title="Chỉnh sửa chia cụm (Chunk)"
            className="inline-flex items-center gap-1 rounded-full border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700 transition hover:bg-sky-500/20 dark:text-sky-300"
          >
            <Scissors className="h-3 w-3" />
            <span>Sửa chunk</span>
          </button>
        </div>

        <div className="flex items-center gap-4 text-slate-600 dark:text-slate-300">
          <label className="flex items-center gap-1.5" title="Cỡ chữ teleprompter">
            <ALargeSmall className="h-4 w-4 text-slate-400" />
            <input
              type="range"
              min={20}
              max={44}
              step={2}
              value={fontSize}
              onChange={(e) => onFontSizeChange(Number(e.target.value))}
              className="h-1 w-20 cursor-pointer accent-indigo-500"
            />
            <span className="w-8 font-mono text-[11px]">{fontSize}px</span>
          </label>

          <label className="flex items-center gap-1.5" title="Khoảng cách dòng">
            <AlignJustify className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="range"
              min={1.5}
              max={2.6}
              step={0.1}
              value={lineHeight}
              onChange={(e) => onLineHeightChange(Number(e.target.value))}
              className="h-1 w-16 cursor-pointer accent-indigo-500"
            />
            <span className="w-7 font-mono text-[11px]">{lineHeight.toFixed(1)}</span>
          </label>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-[36%] z-0 border-t border-dashed border-indigo-500/15 dark:border-indigo-400/15"
      />

      <div
        ref={scrollContainerRef}
        onWheel={handleUserScrollIntent}
        onTouchMove={handleUserScrollIntent}
        className="relative z-10 flex-1 overflow-y-auto px-6 sm:px-10"
        style={{ maxHeight: 'calc(100vh - 340px)' }}
      >
        <div
          className="mx-auto max-w-3xl"
          style={{
            paddingTop: '5vh',
            paddingBottom: '34vh',
            fontSize: `${fontSize}px`,
            lineHeight: ipaMode === 'ruby' ? Math.max(lineHeight, 2.05) : lineHeight,
          }}
        >
          {useSentenceBlocks ? (
            <div className="space-y-6">
              {sentenceBlocks.map((block) => {
                const viLine = translations[block.sentenceIndex]
                return (
                  <div
                    key={block.sentenceIndex}
                    className={`rounded-xl border border-transparent p-2 transition ${
                      block.paragraphBreakAfter ? 'mb-8' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-2 tracking-[-0.01em]">
                      {renderWordList(block.words, block.chunkGroups)}
                    </div>

                    {ipaMode === 'sentence' && block.sentIpa && (
                      <p className="mt-2 font-mono text-[14px] leading-relaxed text-indigo-600/90 dark:text-indigo-300/85">
                        /{block.sentIpa}/
                      </p>
                    )}

                    {showVietnamese && (
                      <p className="mt-1.5 text-[15px] leading-relaxed text-emerald-700/90 dark:text-emerald-300/85">
                        {viLine ? (
                          viLine
                        ) : isTranslating ? (
                          <span className="italic opacity-60">Đang dịch câu này...</span>
                        ) : (
                          ''
                        )}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div>
              {paragraphGroups.map((para, pIdx) => (
                <div
                  key={pIdx}
                  className="mb-8 flex flex-wrap items-baseline gap-x-1.5 gap-y-2 tracking-[-0.01em]"
                >
                  {renderWordList(para.words, para.chunkGroups)}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showFollowBtn && isPlaying && (
        <button
          type="button"
          onClick={handleSnapBack}
          className="absolute right-5 bottom-4 z-20 inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg transition hover:bg-indigo-500"
        >
          <Crosshair className="h-3.5 w-3.5" />
          <span>Theo dõi giọng đọc</span>
        </button>
      )}
    </div>
  )
})
