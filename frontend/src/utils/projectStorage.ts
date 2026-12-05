import type { SavedProjectDetail, SavedProjectSummary } from '../types'

const STORAGE_KEY = 'shadowspeak_saved_projects_v1'

function readAllLocal(): SavedProjectDetail[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SavedProjectDetail[]) : []
  } catch {
    return []
  }
}

function writeAllLocal(items: SavedProjectDetail[]): void {
  const sorted = [...items].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
  )
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted))
  } catch {
    // If localStorage quota is tight, strip cached result payloads from older items
    const compact = sorted.map((p, idx) => (idx < 3 ? p : { ...p, result: null }))
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compact))
    } catch {
      const bare = sorted.map((p) => ({ ...p, result: null }))
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(bare))
      } catch {
        // ignore if storage completely unavailable
      }
    }
  }
}

export function listLocalProjects(): SavedProjectSummary[] {
  return readAllLocal().map(({ result: _res, ...summary }) => summary)
}

export function getLocalProjectDetail(id: string): SavedProjectDetail | null {
  return readAllLocal().find((p) => p.id === id) ?? null
}

export function upsertLocalProject(project: SavedProjectDetail): void {
  const existing = readAllLocal().filter((p) => p.id !== project.id)
  existing.unshift(project)
  writeAllLocal(existing)
}

export function renameLocalProject(id: string, title: string): void {
  const now = new Date().toISOString()
  const updated = readAllLocal().map((p) =>
    p.id === id ? { ...p, title, updated_at: now } : p,
  )
  writeAllLocal(updated)
}

export function deleteLocalProject(id: string): void {
  writeAllLocal(readAllLocal().filter((p) => p.id !== id))
}

export function mergeRemoteAndLocalProjects(
  remote: SavedProjectSummary[],
): SavedProjectSummary[] {
  const localMap = new Map<string, SavedProjectSummary>()
  for (const p of listLocalProjects()) {
    localMap.set(p.id, p)
  }
  for (const r of remote) {
    const existing = localMap.get(r.id)
    if (!existing || new Date(r.updated_at).getTime() >= new Date(existing.updated_at).getTime()) {
      localMap.set(r.id, r)
    }
  }
  return Array.from(localMap.values()).sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
  )
}
