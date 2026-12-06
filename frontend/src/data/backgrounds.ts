import type { BackgroundPresetId, VideoBgPreset } from '../types'

export interface BackgroundPresetOption {
  id: BackgroundPresetId
  label: string
  desc: string
  imageUrl: string | null
  videoPreset: VideoBgPreset | null
  swatchGradient: string
}

export const BACKGROUND_PRESETS: BackgroundPresetOption[] = [
  {
    id: 'none',
    label: 'Mặc định',
    desc: 'Nền trơn tối giản, tập trung tối đa',
    imageUrl: null,
    videoPreset: null,
    swatchGradient: 'from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900',
  },
  {
    id: 'sunset-clouds',
    label: 'Mây hoàng hôn',
    desc: 'Màu nước hồng đào & tím oải hương dịu',
    imageUrl: '/backgrounds/sunset-clouds.webp',
    videoPreset: 'sunset-clouds',
    swatchGradient: 'from-rose-200 via-orange-100 to-violet-200',
  },
  {
    id: 'misty-forest',
    label: 'Rừng sương sớm',
    desc: 'Xanh lá xô thơm & sương mai êm dịu',
    imageUrl: '/backgrounds/misty-forest.webp',
    videoPreset: 'misty-forest',
    swatchGradient: 'from-emerald-100 via-teal-100 to-stone-100',
  },
  {
    id: 'sakura-breeze',
    label: 'Hoa anh đào dịu',
    desc: 'Cánh hoa anh đào pastel & nền kem ấm',
    imageUrl: '/backgrounds/sakura-breeze.webp',
    videoPreset: 'sakura-breeze',
    swatchGradient: 'from-pink-100 via-rose-50 to-amber-50',
  },
  {
    id: 'dawn-lake',
    label: 'Mặt hồ bình minh',
    desc: 'Xanh trời pastel phản chiếu mặt hồ tĩnh lặng',
    imageUrl: '/backgrounds/dawn-lake.webp',
    videoPreset: 'dawn-lake',
    swatchGradient: 'from-sky-100 via-indigo-100 to-rose-100',
  },
  {
    id: 'starry-night',
    label: 'Đêm sao nhẹ',
    desc: 'Chạng vạng xanh chàm & ánh sao dịu mắt',
    imageUrl: '/backgrounds/starry-night.webp',
    videoPreset: 'starry-night',
    swatchGradient: 'from-indigo-900 via-slate-800 to-purple-900',
  },
]

export function getBackgroundPreset(id: BackgroundPresetId): BackgroundPresetOption {
  return BACKGROUND_PRESETS.find((b) => b.id === id) ?? BACKGROUND_PRESETS[0]
}
