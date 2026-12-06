import type { FinalConsonantInfo, ScoreWordResponse } from '../types'

function normalizeAlpha(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9']/g, '')
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j]
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + cost)
      diag = temp
    }
  }
  return prev[b.length]
}

/**
 * Lightweight client-side fallback pronunciation scorer used only if `/api/score-word`
 * is temporarily unreachable (offline/network interruption).
 */
export function fallbackScoreWord(
  targetWord: string,
  spokenCandidates: string[],
  targetIpa: string,
  fc: FinalConsonantInfo | null,
): ScoreWordResponse {
  const cleanTarget = normalizeAlpha(targetWord)
  const expanded: string[] = []
  for (const raw of spokenCandidates) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    expanded.push(trimmed)
    if (trimmed.includes(' ')) {
      for (const tok of trimmed.split(/\s+/)) {
        if (tok.trim()) expanded.push(tok.trim())
      }
    }
  }

  if (expanded.length === 0) {
    return {
      target_word: targetWord,
      target_ipa: targetIpa,
      best_spoken: '',
      spoken_ipa: '',
      score: 0,
      passed: false,
      verdict_vi: 'Chưa nhận diện được giọng đọc — hãy nói to, rõ sát micro rồi thử lại.',
      issues_vi: ['Không nghe rõ từ vừa đọc. Hãy nghe lại giọng mẫu rồi thử lại.'],
      tip_vi: fc?.tip_vi ?? null,
      final_consonant: fc,
    }
  }

  let bestScore = -1
  let bestSpoken = expanded[0]
  for (const cand of expanded) {
    const cleanCand = normalizeAlpha(cand)
    if (!cleanCand) continue
    if (cleanCand === cleanTarget) {
      bestScore = 100
      bestSpoken = cand
      break
    }
    const dist = levenshtein(cleanTarget, cleanCand)
    const sim = Math.max(0, 1 - dist / Math.max(cleanTarget.length, cleanCand.length))
    const sc = Math.round(sim * 100)
    if (sc > bestScore) {
      bestScore = sc
      bestSpoken = cand
    }
  }

  const issues: string[] = []
  const bestNorm = normalizeAlpha(bestSpoken)
  if (bestScore < 100) {
    if (fc && bestNorm.length < cleanTarget.length && cleanTarget.startsWith(bestNorm)) {
      bestScore = Math.min(bestScore, 74)
      issues.push(
        `Có vẻ bạn bị thiếu âm cuối ${fc.suffix_ipa ?? fc.ipa} (máy nghe giống "${bestSpoken}" thay vì "${targetWord}").`,
      )
    } else {
      issues.push(
        `Máy nhận diện nghe giống "${bestSpoken}". Hãy bấm "Nghe chậm 0.65x" để chú ý từng âm rồi đọc lại.`,
      )
    }
  }

  const score = Math.max(0, Math.min(100, bestScore))
  const passed = score >= 85
  return {
    target_word: targetWord,
    target_ipa: targetIpa,
    best_spoken: bestSpoken,
    spoken_ipa: '',
    score,
    passed,
    verdict_vi:
      score === 100
        ? 'Chuẩn xác tuyệt đối! Phát âm rất rõ ràng.'
        : passed
          ? 'Rất tốt! Phát âm đạt chuẩn.'
          : score >= 65
            ? 'Gần đúng — hãy chỉnh nhẹ lỗi bên dưới rồi đọc lại nhé!'
            : 'Chưa khớp — nghe mẫu chậm (0.65x) rồi thử lại nhé!',
    issues_vi: issues,
    tip_vi: fc?.tip_vi ?? null,
    final_consonant: fc,
  }
}
