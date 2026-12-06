import type {
  ChunkInfo,
  ExportJobStatus,
  ExportVideoRequest,
  NormalizeResponse,
  ProjectSettings,
  SavedProjectDetail,
  SavedProjectSummary,
  ScoreWordResponse,
  SentenceInfo,
  SynthesizeRequest,
  SynthesizeResponse,
  SynthesizeWordResponse,
  VoiceInfo,
} from '../types'

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export function apiUrl(path: string): string {
  if (!path) return path
  if (/^https?:\/\//i.test(path)) return path
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let resp: Response
  try {
    resp = await fetch(apiUrl(url), {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    throw new ApiError(
      'Không thể kết nối tới máy chủ ShadowSpeak. Hãy kiểm tra mạng hoặc đảm bảo backend đang chạy.',
      0,
    )
  }

  if (!resp.ok) {
    let detail = `Yêu cầu thất bại (mã ${resp.status}).`
    try {
      const body = (await resp.json()) as { detail?: string }
      if (body.detail) detail = body.detail
    } catch {
      // ignore non-JSON body
    }
    throw new ApiError(detail, resp.status)
  }

  return (await resp.json()) as T
}

export function fetchVoices() {
  return requestJson<VoiceInfo[]>('/api/voices')
}

export function normalizePassage(text: string) {
  return requestJson<NormalizeResponse>('/api/normalize', {
    method: 'POST',
    body: JSON.stringify({ text }),
  })
}

export function synthesizePassage(payload: SynthesizeRequest, signal?: AbortSignal) {
  return requestJson<SynthesizeResponse>('/api/synthesize', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal,
  })
}

export function synthesizeSingleWord(
  word: string,
  voice: string,
  rate = 1.0,
  signal?: AbortSignal,
) {
  return requestJson<SynthesizeWordResponse>('/api/synthesize-word', {
    method: 'POST',
    body: JSON.stringify({ word, voice, rate }),
    signal,
  })
}

export function scoreSingleWord(
  targetWord: string,
  spokenCandidates: string[],
  signal?: AbortSignal,
) {
  return requestJson<ScoreWordResponse>('/api/score-word', {
    method: 'POST',
    body: JSON.stringify({
      target_word: targetWord,
      spoken_candidates: spokenCandidates,
    }),
    signal,
  })
}

export function translateSentences(sentences: string[]) {
  return requestJson<{ translations: string[] }>('/api/translate', {
    method: 'POST',
    body: JSON.stringify({ sentences }),
  })
}

// --- Video & Subtitle Export ---

export async function uploadVideoAsset(file: File): Promise<{ asset_id: string; filename: string }> {
  const form = new FormData()
  form.append('file', file)
  const resp = await fetch(apiUrl('/api/export-video/upload-asset'), {
    method: 'POST',
    body: form,
  })
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { detail?: string }
    throw new ApiError(body.detail ?? 'Tải ảnh lên thất bại.', resp.status)
  }
  return (await resp.json()) as { asset_id: string; filename: string }
}

export function startExportVideo(payload: ExportVideoRequest) {
  return requestJson<ExportJobStatus>('/api/export-video', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function getExportVideoStatus(jobId: string) {
  return requestJson<ExportJobStatus>(`/api/export-video/${jobId}`)
}

export async function downloadSubtitles(payload: {
  format: 'srt' | 'vtt'
  mode: 'sentence' | 'chunk'
  sentences: SentenceInfo[]
  chunks: ChunkInfo[]
  title: string
}) {
  const resp = await fetch(apiUrl('/api/export-subtitles'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!resp.ok) {
    throw new ApiError('Xuất file phụ đề thất bại.', resp.status)
  }
  const blob = await resp.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `shadowspeak_${payload.mode}.${payload.format}`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// --- Saved Projects CRUD ---

export function fetchProjects() {
  return requestJson<SavedProjectSummary[]>('/api/projects')
}

export function fetchProjectDetail(id: string) {
  return requestJson<SavedProjectDetail>(`/api/projects/${id}`)
}

export function createProject(payload: {
  title: string
  original_text: string
  normalized_text: string
  settings: Partial<ProjectSettings>
  result: SynthesizeResponse | null
  audio_key: string | null
}) {
  return requestJson<SavedProjectDetail>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function renameProject(id: string, title: string) {
  return requestJson<SavedProjectDetail>(`/api/projects/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  })
}

export function deleteProject(id: string) {
  return requestJson<{ deleted: boolean }>(`/api/projects/${id}`, {
    method: 'DELETE',
  })
}
