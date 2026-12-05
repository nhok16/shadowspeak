export interface SamplePassage {
  id: string
  title: string
  level: string
  focus: string
  text: string
}

export const SAMPLE_PASSAGES: SamplePassage[] = [
  {
    id: 'core-100',
    title: 'Thói quen luyện nói mỗi sáng (~100 từ)',
    level: 'B1',
    focus: 'Tổng hợp số, viết tắt & âm cuối',
    text: `Dr. Lin started her morning at 7:30am with a $5 cup of fresh coffee. In 2025, over 50% of English learners practiced speaking for at least 15 minutes every single day. They watched short videos, asked thoughtful questions, and worked hard to pronounce final sounds clearly.

When you shadow a native speaker, don't rush through the endings of words like "worked", "watched", or "asks". Instead, listen carefully to the natural rhythm, breathe between meaningful phrases, and imitate both the melody & the crisp consonants. Small daily steps build lasting confidence in U.S. and U.K. conversations.`,
  },
  {
    id: 'ed-s-drill',
    title: 'Đặc trị đuôi -ed (/t/ /d/ /ɪd/) & -s/-es',
    level: 'B1',
    focus: 'Luyện âm cuối -ed & -s/-es',
    text: `Yesterday, Mark finished his tasks early, packed his laptop, and walked to the train station. He watched two quick lessons on his phone, practiced tricky phrases, and noticed how native speakers pronounced endings cleanly.

When he arrived at the office, his teammates smiled, shared fresh ideas, and discussed the upcoming updates. Every time someone asks clear questions or explains complex topics, the whole team moves faster and avoids costly mistakes.`,
  },
  {
    id: 'consonant-clusters',
    title: 'Cụm phụ âm cuối khó (/kt/, /sks/, /sts/, /ŋk/)',
    level: 'B2',
    focus: 'Cụm phụ âm cuối & âm bật',
    text: `Most students think that fast speech sounds impressive, yet experts insist that crisp final clusters matter much more. Listen closely when someone speaks about complex tests, strict budgets, or difficult tasks in the workplace.

If you drop the last sound in "worlds", "facts", or "worked", listeners must guess what you meant. Slow down at first, release each crisp /t/, /k/, and /s/ cleanly, and soon your tongue will build effortless muscle memory.`,
  },
  {
    id: 'daily-cafe',
    title: 'Giao tiếp hàng ngày · Quán cà phê & Lịch trình',
    level: 'A2–B1',
    focus: 'Hội thoại tự nhiên & nhịp điệu',
    text: `Good morning! Could I get a medium iced latte with oat milk and a warm croissant, please? I have a quick meeting at 9:15am, so I'd love to grab it to go.

That comes to $8.50 in total. Thanks so much! If the rain stops before noon, I plan to walk through the park, call my friend in London, and pick up some fresh fruit on my way back home.`,
  },
  {
    id: 'job-interview',
    title: 'Phỏng vấn & Công việc · Giới thiệu dự án',
    level: 'B2',
    focus: 'Trọng âm câu & thuyết trình',
    text: `Over the past three years, I've led a small engineering team focused on improving checkout speed and reliability. In our last release, we cut page load times by 40% and reduced customer support tickets by nearly half.

What I enjoyed most wasn't just solving technical bottlenecks, but working closely with designers and product managers to ship features that genuinely helped users save time every single day.`,
  },
  {
    id: 'ielts-part2',
    title: 'IELTS Speaking Part 2 · Kỹ năng đáng nhớ',
    level: 'B2–C1',
    focus: 'Tách cụm tư duy (Thought Groups)',
    text: `One skill that completely changed my daily routine is public speaking. A few years ago, I felt nervous whenever I had to present in front of even ten people, because I worried about forgetting my words or making small grammar mistakes.

Everything shifted when I started recording myself for five minutes each night. Instead of memorizing stiff scripts, I focused on pausing between thought groups, stressing key ideas, and speaking at a calm, steady pace.`,
  },
]

export const DEFAULT_SAMPLE_TEXT = SAMPLE_PASSAGES[0].text
