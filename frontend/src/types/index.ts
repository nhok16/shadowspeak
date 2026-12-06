export type FinalConsonantCategory = 'plosive' | 'sibilant' | 'fricative' | 'nasal_lateral'
export type FinalConsonantMode = 'off' | 'light' | 'medium' | 'strong'
export type IpaDisplayMode = 'off' | 'ruby' | 'sentence'
export type ChunkDisplayStyle = 'slash' | 'tint'
export type ChunkWaitMode = 'auto' | 'space'
export type AspectRatio = '16:9' | '9:16'
export type VideoQuality = '720p' | '1080p'
export type VideoTheme = 'midnight' | 'warm_studio' | 'clean_light' | 'youtube_bold'
export type BackgroundPresetId =
  | 'none'
  | 'sunset-clouds'
  | 'misty-forest'
  | 'sakura-breeze'
  | 'dawn-lake'
  | 'starry-night'
export type VideoBgPreset = Exclude<BackgroundPresetId, 'none'>

export interface VoiceInfo {
  id: string
  name: string
  locale: string
  accent: 'US' | 'UK'
  gender: 'female' | 'male'
  description_vi: string
  preview_url: string
  tag_vi?: string | null
}

export interface TokenSpan {
  index: number
  display: string
  normalized: string
  norm_words: string[]
  changed: boolean
  sentence_index: number
  paragraph_break_after: boolean
}

export interface NormalizeResponse {
  original_text: string
  normalized_text: string
  spans: TokenSpan[]
  changed_count: number
  word_count: number
  char_count: number
}

export interface FinalConsonantInfo {
  ipa: string
  cluster_ipa: string | null
  category: FinalConsonantCategory
  letters_start: number
  letters_end: number
  suffix_type: 's' | 'ed' | null
  suffix_ipa: string | null
  is_cluster: boolean
  is_plosive: boolean
  tip_vi: string
}

export interface FinalConsonantSummaryItem {
  word: string
  ipa: string
  final_consonant: FinalConsonantInfo
  occurrences: number
  word_indices: number[]
}

export interface WordToken {
  index: number
  display: string
  normalized: string
  start_ms: number
  end_ms: number
  sentence_index: number
  chunk_index: number
  paragraph_break_after: boolean
  ipa: string | null
  stressed_span: [number, number] | null
  is_content_word: boolean
  pos: string
  final_consonant: FinalConsonantInfo | null
}

export interface SentenceInfo {
  index: number
  text: string
  start_word_idx: number
  end_word_idx: number
  start_ms: number
  end_ms: number
}

export interface ChunkInfo {
  index: number
  sentence_index: number
  text: string
  start_word_idx: number
  end_word_idx: number
  start_ms: number
  end_ms: number
}

export interface SynthesizeRequest {
  text: string
  normalized_text?: string | null
  voice: string
  rate: number
  provider?: string
  final_consonant_mode?: FinalConsonantMode
  enhance_stress?: boolean
  chunk_mode?: boolean
  chunk_pause_ms?: number
  custom_chunk_breaks?: number[] | null
}

export interface SynthesizeResponse {
  audio_url: string
  audio_key: string
  duration_ms: number
  cache_hit: boolean
  provider: string
  aligned_by: 'word_boundary' | 'forced_alignment' | 'interpolated'
  voice: string
  rate: number
  final_consonant_mode: FinalConsonantMode
  enhance_stress: boolean
  chunk_mode: boolean
  chunk_pause_ms: number
  original_text: string
  normalized_text: string
  words: WordToken[]
  sentences: SentenceInfo[]
  chunks: ChunkInfo[]
  final_consonant_summary: FinalConsonantSummaryItem[]
}

export interface SynthesizeWordResponse {
  word: string
  audio_url: string
  rate: number
  ipa: string
  stressed_span: [number, number] | null
  final_consonant: FinalConsonantInfo | null
  tip_vi: string | null
}

export interface ScoreWordResponse {
  target_word: string
  target_ipa: string
  best_spoken: string
  spoken_ipa: string
  score: number
  passed: boolean
  verdict_vi: string
  issues_vi: string[]
  tip_vi: string | null
  final_consonant: FinalConsonantInfo | null
}

export interface ExportVideoRequest {
  text: string
  normalized_text?: string | null
  voice: string
  rate: number
  provider?: string
  final_consonant_mode: FinalConsonantMode
  enhance_stress: boolean
  chunk_mode: boolean
  chunk_pause_ms: number
  custom_chunk_breaks?: number[] | null
  aspect_ratio: AspectRatio
  quality?: VideoQuality
  theme: VideoTheme
  bg_color?: string | null
  bg_preset?: VideoBgPreset | null
  bg_image_id?: string | null
  logo_image_id?: string | null
  title: string
  include_intro: boolean
  two_pass: boolean
  show_ipa: boolean
  show_final_consonants: boolean
  show_chunks: boolean
  chunk_display_style: ChunkDisplayStyle
  show_sentence_stress: boolean
}

export interface ExportJobStatus {
  job_id: string
  status: 'queued' | 'running' | 'completed' | 'failed'
  progress: number
  stage_label: string
  download_url: string | null
  filename: string | null
  error: string | null
}

export interface ProjectSettings {
  voice: string
  rate: number
  ipaMode: IpaDisplayMode
  showWordStress: boolean
  showSentenceStress: boolean
  enhanceStress: boolean
  showFinalConsonants: boolean
  finalConsonantMode: FinalConsonantMode
  chunkMode: boolean
  chunkDisplayStyle: ChunkDisplayStyle
  chunkPauseMs: number
  customChunkBreaks: number[] | null
  fontSize: number
  lineHeight: number
}

export interface SavedProjectSummary {
  id: string
  title: string
  original_text: string
  normalized_text: string
  settings: Partial<ProjectSettings>
  audio_key: string | null
  word_count: number
  created_at: string
  updated_at: string
}

export interface SavedProjectDetail extends SavedProjectSummary {
  result: SynthesizeResponse | null
}
