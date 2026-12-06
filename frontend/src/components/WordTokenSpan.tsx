import { memo, useCallback, useMemo } from 'react'
import { Volume2 } from 'lucide-react'
import type { FinalConsonantCategory, IpaDisplayMode, WordToken } from '../types'

const CATEGORY_TEXT_CLASS: Record<FinalConsonantCategory, string> = {
  plosive: 'text-amber-600 dark:text-amber-400 font-bold',
  sibilant: 'text-cyan-600 dark:text-cyan-400 font-bold',
  fricative: 'text-rose-600 dark:text-rose-400 font-bold',
  nasal_lateral: 'text-emerald-600 dark:text-emerald-400 font-bold',
}

const CATEGORY_ACTIVE_CLASS: Record<FinalConsonantCategory, string> = {
  plosive: 'text-amber-200 font-extrabold underline decoration-amber-300 underline-offset-4',
  sibilant: 'text-cyan-200 font-extrabold underline decoration-cyan-300 underline-offset-4',
  fricative: 'text-rose-200 font-extrabold underline decoration-rose-300 underline-offset-4',
  nasal_lateral: 'text-emerald-200 font-extrabold underline decoration-emerald-300 underline-offset-4',
}

const SUFFIX_BADGE_CLASS: Record<FinalConsonantCategory, string> = {
  plosive: 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40',
  sibilant: 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/40',
  fricative: 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40',
  nasal_lateral: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
}

interface TextSegment {
  text: string
  isStressed: boolean
  isFinal: boolean
}

function segmentWordDisplay(
  text: string,
  stressedSpan: [number, number] | null,
  finalRange: [number, number] | null,
): TextSegment[] {
  const n = text.length
  if (n === 0) return []
  const segments: TextSegment[] = []

  for (let i = 0; i < n; i++) {
    const isStressed = Boolean(stressedSpan && i >= stressedSpan[0] && i < stressedSpan[1])
    const isFinal = Boolean(finalRange && i >= finalRange[0] && i < finalRange[1])
    const prev = segments[segments.length - 1]
    if (prev && prev.isStressed === isStressed && prev.isFinal === isFinal) {
      prev.text += text[i]
    } else {
      segments.push({ text: text[i], isStressed, isFinal })
    }
  }
  return segments
}

interface WordTokenSpanProps {
  word: WordToken
  isActive: boolean
  isPast: boolean
  isSelected?: boolean
  ipaMode: IpaDisplayMode
  showWordStress: boolean
  showSentenceStress: boolean
  showFinalConsonants: boolean
  registerWordRef: (wordIndex: number, node: HTMLSpanElement | null) => void
  onWordClick: (wordIndex: number) => void
  onSpeakWord: (word: WordToken) => void
}

export const WordTokenSpan = memo(function WordTokenSpan({
  word,
  isActive,
  isPast,
  isSelected = false,
  ipaMode,
  showWordStress,
  showSentenceStress,
  showFinalConsonants,
  registerWordRef,
  onWordClick,
  onSpeakWord,
}: WordTokenSpanProps) {
  const fc = showFinalConsonants ? word.final_consonant : null
  const stressedSpan = showWordStress ? word.stressed_span : null

  const { mainText, trailingPunct } = useMemo(() => {
    if (
      fc?.suffix_ipa &&
      fc.letters_end > 0 &&
      fc.letters_end < word.display.length &&
      /^[^A-Za-z0-9]+$/.test(word.display.slice(fc.letters_end))
    ) {
      return {
        mainText: word.display.slice(0, fc.letters_end),
        trailingPunct: word.display.slice(fc.letters_end),
      }
    }
    return { mainText: word.display, trailingPunct: '' }
  }, [word.display, fc])

  const segments = useMemo(
    () =>
      segmentWordDisplay(
        mainText,
        stressedSpan,
        fc ? [fc.letters_start, fc.letters_end] : null,
      ),
    [mainText, stressedSpan, fc],
  )

  const handleRef = useCallback(
    (node: HTMLSpanElement | null) => {
      registerWordRef(word.index, node)
    },
    [registerWordRef, word.index],
  )

  // Sentence stress visual weight (avoid stacking opacity on isPast so Light Mode stays legible)
  const isUnstressedFunc = showSentenceStress && !word.is_content_word
  const sentenceStressClass = showSentenceStress
    ? word.is_content_word
      ? 'font-semibold'
      : 'font-normal'
    : ''

  const containerStateClass = isActive
    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/30 dark:bg-indigo-500'
    : isPast
      ? 'text-slate-500/80 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-500 dark:hover:bg-slate-800/80 dark:hover:text-slate-200'
      : isUnstressedFunc
        ? 'text-slate-600 hover:bg-indigo-500/10 dark:text-slate-400 dark:hover:bg-indigo-400/15'
        : 'text-slate-900 hover:bg-indigo-500/10 dark:text-slate-100 dark:hover:bg-indigo-400/15'

  const tooltip = [
    `${(word.start_ms / 1000).toFixed(2)}s`,
    word.ipa ?? '',
    fc ? `Âm cuối: ${fc.cluster_ipa ?? fc.ipa}` : '',
    'Bấm để nghe & chấm phát âm từ này · Bấm icon loa để nghe chậm 0.65x',
  ]
    .filter(Boolean)
    .join(' · ')

  const selectedRingClass =
    isSelected && !isActive
      ? 'ring-2 ring-indigo-500/75 bg-indigo-500/12 dark:ring-indigo-400/80 dark:bg-indigo-400/20'
      : ''

  return (
    <span className="group/word relative inline-flex flex-col items-center align-baseline">
      <span
        ref={handleRef}
        data-word-idx={word.index}
        onClick={() => onWordClick(word.index)}
        title={tooltip}
        aria-label={word.display}
        className={`relative inline-flex cursor-pointer items-baseline rounded-lg px-1 py-0.5 transition-colors duration-100 ${containerStateClass} ${selectedRingClass} ${sentenceStressClass}`}
      >
        <span aria-hidden="true">
          {segments.map((seg, idx) => {
            const finalClass = seg.isFinal && fc
              ? `${isActive ? CATEGORY_ACTIVE_CLASS[fc.category] : CATEGORY_TEXT_CLASS[fc.category]} ${
                  fc.is_cluster ? 'underline decoration-dotted decoration-2 underline-offset-4' : ''
                }`
              : ''
            const stressClass = seg.isStressed
              ? isActive
                ? 'font-extrabold underline decoration-white/60 underline-offset-2'
                : isPast
                  ? 'font-bold'
                  : 'font-extrabold text-slate-950 dark:text-white'
              : ''
            return (
              <span key={idx} className={`${stressClass} ${finalClass}`.trim()}>
                {seg.text}
              </span>
            )
          })}
        </span>

        {/* Small suffix badge for -s/-es and -ed pronunciation, placed before trailing punctuation */}
        {fc?.suffix_ipa && (
          <span
            aria-hidden="true"
            className={`ml-0.5 -translate-y-1.5 rounded border px-1 py-0 font-mono text-[10px] leading-[1.35] font-semibold ${
              isActive
                ? 'border-white/40 bg-white/20 text-white'
                : SUFFIX_BADGE_CLASS[fc.category]
            }`}
          >
            {fc.suffix_ipa}
          </span>
        )}

        {trailingPunct && <span aria-hidden="true">{trailingPunct}</span>}

        {/* Quick hover button to hear slow isolated word pronunciation */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSpeakWord(word)
          }}
          aria-label={`Nghe riêng từ ${word.display}`}
          title={`Nghe riêng từ "${word.display}" (đọc chậm)`}
          className="pointer-events-none absolute -top-3.5 right-0 z-20 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/90 text-white opacity-0 shadow-sm transition group-hover/word:pointer-events-auto group-hover/word:opacity-100 hover:bg-indigo-600 dark:bg-indigo-500"
        >
          <Volume2 className="h-3 w-3" />
        </button>
      </span>
      <span className="sr-only">{word.display} </span>

      {/* Ruby IPA stacked neatly under the word */}
      {ipaMode === 'ruby' && word.ipa && (
        <span
          aria-hidden="true"
          className={`mt-0.5 max-w-[9.5rem] select-none whitespace-normal break-words text-center font-mono text-[0.44em] leading-tight tracking-tight ${
            isActive
              ? 'font-semibold text-indigo-600 dark:text-indigo-300'
              : isPast
                ? 'text-slate-500/75 dark:text-slate-500'
                : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          {word.ipa}
        </span>
      )}
    </span>
  )
})
