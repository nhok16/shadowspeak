import { memo, useState } from 'react'
import { Loader2, Volume2, X } from 'lucide-react'
import type {
  FinalConsonantCategory,
  FinalConsonantSummaryItem,
  SynthesizeWordResponse,
} from '../types'

const LEGEND: {
  category: FinalConsonantCategory
  label: string
  phonemes: string
  dotClass: string
  pillClass: string
}[] = [
  {
    category: 'plosive',
    label: 'Âm bật (Plosives)',
    phonemes: '/t/ /d/ /k/ /p/ /b/ /ɡ/',
    dotClass: 'bg-amber-500',
    pillClass: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  {
    category: 'sibilant',
    label: 'Âm gió & tắc-xát',
    phonemes: '/s/ /z/ /ʃ/ /tʃ/ /dʒ/',
    dotClass: 'bg-cyan-500',
    pillClass: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  },
  {
    category: 'fricative',
    label: 'Âm xát răng-môi',
    phonemes: '/θ/ /ð/ /f/ /v/',
    dotClass: 'bg-rose-500',
    pillClass: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  {
    category: 'nasal_lateral',
    label: 'Âm mũi & âm L',
    phonemes: '/m/ /n/ /ŋ/ /l/',
    dotClass: 'bg-emerald-500',
    pillClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
]

const CHIP_STYLE: Record<FinalConsonantCategory, string> = {
  plosive:
    'border-amber-500/35 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-200',
  sibilant:
    'border-cyan-500/35 bg-cyan-500/10 text-cyan-800 hover:bg-cyan-500/20 dark:text-cyan-200',
  fricative:
    'border-rose-500/35 bg-rose-500/10 text-rose-800 hover:bg-rose-500/20 dark:text-rose-200',
  nasal_lateral:
    'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-200',
}

type FilterType = 'all' | 'plosive' | 'ed' | 's' | 'cluster'

interface FinalConsonantPanelProps {
  items: FinalConsonantSummaryItem[]
  activeWordDrill: SynthesizeWordResponse | null
  loadingWord: string | null
  onDrillWord: (word: string) => void
  onCloseDrill: () => void
  onReplayDrill: () => void
}

export const FinalConsonantPanel = memo(function FinalConsonantPanel({
  items,
  activeWordDrill,
  loadingWord,
  onDrillWord,
  onCloseDrill,
  onReplayDrill,
}: FinalConsonantPanelProps) {
  const [filter, setFilter] = useState<FilterType>('all')

  if (items.length === 0 && !activeWordDrill) return null

  const filtered = items.filter((item) => {
    const fc = item.final_consonant
    if (filter === 'plosive') return fc.category === 'plosive'
    if (filter === 'ed') return fc.suffix_type === 'ed'
    if (filter === 's') return fc.suffix_type === 's'
    if (filter === 'cluster') return fc.is_cluster
    return true
  })

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800/90 dark:bg-[#121826]">
      {/* Active Single-Word Slow Drill Card */}
      {activeWordDrill && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-3 dark:bg-indigo-500/15">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-slate-900 dark:text-white">
                {activeWordDrill.word}
              </span>
              {activeWordDrill.ipa && (
                <span className="rounded-md bg-white/80 px-2 py-0.5 font-mono text-xs text-indigo-700 dark:bg-slate-900/70 dark:text-indigo-300">
                  {activeWordDrill.ipa}
                </span>
              )}
              {activeWordDrill.final_consonant?.cluster_ipa && (
                <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-amber-800 dark:text-amber-300">
                  Cụm {activeWordDrill.final_consonant.cluster_ipa}
                </span>
              )}
              {activeWordDrill.final_consonant?.suffix_ipa && (
                <span className="rounded-md bg-cyan-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-cyan-800 dark:text-cyan-300">
                  Đuôi -{activeWordDrill.final_consonant.suffix_type} → {activeWordDrill.final_consonant.suffix_ipa}
                </span>
              )}
            </div>
            {activeWordDrill.tip_vi && (
              <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                {activeWordDrill.tip_vi}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onReplayDrill}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>Nghe chậm (0.65x)</span>
            </button>
            <button
              type="button"
              onClick={onCloseDrill}
              aria-label="Đóng thẻ luyện từ"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Color Legend */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Chú thích màu âm cuối:
        </span>
        {LEGEND.map((g) => (
          <span
            key={g.category}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${g.pillClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${g.dotClass}`} />
            <span>{g.label}</span>
            <span className="font-mono opacity-85">{g.phonemes}</span>
          </span>
        ))}
      </div>

      {/* Notable Final-Consonant Words List */}
      <div className="border-t border-slate-200/80 pt-3 dark:border-slate-800">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Từ có âm cuối cần chú ý ({items.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bấm vào bất kỳ từ nào để nghe đọc chậm, tách âm và xem mẹo đặt lưỡi/môi
            </p>
          </div>

          <div className="flex flex-wrap gap-1 text-xs">
            {(
              [
                ['all', 'Tất cả'],
                ['plosive', 'Âm bật'],
                ['ed', 'Đuôi -ed'],
                ['s', 'Đuôi -s/-es'],
                ['cluster', 'Cụm phụ âm'],
              ] as [FilterType, string][]
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  filter === val
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="py-2 text-xs text-slate-500 dark:text-slate-400">
            Không có từ nào thuộc nhóm lọc này trong đoạn văn hiện tại.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {filtered.map((item) => {
              const fc = item.final_consonant
              const isBusy = loadingWord?.toLowerCase() === item.word.toLowerCase()
              return (
                <button
                  key={item.word.toLowerCase()}
                  type="button"
                  onClick={() => onDrillWord(item.word)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition ${CHIP_STYLE[fc.category]}`}
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 opacity-80" />
                  )}
                  <span className="font-semibold">{item.word}</span>
                  <span className="font-mono text-[11px] opacity-80">
                    {fc.cluster_ipa ?? fc.ipa}
                  </span>
                  {fc.suffix_ipa && (
                    <span className="rounded bg-black/10 px-1 py-0.2 font-mono text-[10px] font-bold dark:bg-white/15">
                      -{fc.suffix_type}→{fc.suffix_ipa}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
})
