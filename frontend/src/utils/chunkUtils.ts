import type { ChunkInfo, WordToken } from '../types'

export type ChunkPreset = 'punct' | 'every3' | 'every4' | 'every5' | 'every6' | 'sentence'

const CLAUSE_PUNCT_RE = /[,;:—–-]["'”’)\]]*$/

export function getSentenceStartSet(words: WordToken[]): Set<number> {
  const starts = new Set<number>()
  let prev = -1
  for (const w of words) {
    if (w.sentence_index !== prev) {
      starts.add(w.index)
      prev = w.sentence_index
    }
  }
  return starts
}

export function normalizeBreakIndices(
  words: WordToken[],
  rawBreaks: Iterable<number>,
): number[] {
  if (words.length === 0) return []
  const valid = new Set<number>(getSentenceStartSet(words))
  for (const idx of rawBreaks) {
    if (idx >= 0 && idx < words.length) {
      valid.add(idx)
    }
  }
  valid.add(0)
  return Array.from(valid).sort((a, b) => a - b)
}

export function rebuildChunksFromBreaks(
  words: WordToken[],
  customBreaks: Iterable<number>,
): { words: WordToken[]; chunks: ChunkInfo[]; breaks: number[] } {
  if (words.length === 0) {
    return { words: [], chunks: [], breaks: [] }
  }
  const starts = normalizeBreakIndices(words, customBreaks)
  const nextWords: WordToken[] = words.map((w) => ({ ...w }))
  const chunks: ChunkInfo[] = []

  for (let cIdx = 0; cIdx < starts.length; cIdx++) {
    const sIdx = starts[cIdx]
    const eIdx = cIdx + 1 < starts.length ? starts[cIdx + 1] - 1 : nextWords.length - 1
    if (sIdx > eIdx || sIdx >= nextWords.length) continue

    const group = nextWords.slice(sIdx, eIdx + 1)
    for (const w of group) {
      w.chunk_index = cIdx
    }
    chunks.push({
      index: cIdx,
      sentence_index: group[0].sentence_index,
      text: group.map((w) => w.display).join(' '),
      start_word_idx: group[0].index,
      end_word_idx: group[group.length - 1].index,
      start_ms: group[0].start_ms,
      end_ms: group[group.length - 1].end_ms,
    })
  }

  return { words: nextWords, chunks, breaks: starts }
}

export function buildPresetBreaks(words: WordToken[], preset: ChunkPreset): number[] {
  if (words.length === 0) return []

  const sentMap = new Map<number, WordToken[]>()
  for (const w of words) {
    const arr = sentMap.get(w.sentence_index) ?? []
    arr.push(w)
    sentMap.set(w.sentence_index, arr)
  }

  const breaks: number[] = []
  const stepMap: Record<Exclude<ChunkPreset, 'punct' | 'sentence'>, number> = {
    every3: 3,
    every4: 4,
    every5: 5,
    every6: 6,
  }

  for (const sentWords of sentMap.values()) {
    if (sentWords.length === 0) continue
    breaks.push(sentWords[0].index)

    if (preset === 'sentence') {
      continue
    }

    if (preset === 'punct') {
      for (let i = 1; i < sentWords.length; i++) {
        if (CLAUSE_PUNCT_RE.test(sentWords[i - 1].display)) {
          breaks.push(sentWords[i].index)
        }
      }
      continue
    }

    const step = stepMap[preset]
    let pos = 0
    while (sentWords.length - pos > step) {
      const nextPos = pos + step
      // Avoid leaving a 1-word orphan at the end of a sentence
      if (sentWords.length - nextPos === 1) {
        break
      }
      breaks.push(sentWords[nextPos].index)
      pos = nextPos
    }
  }

  return normalizeBreakIndices(words, breaks)
}
