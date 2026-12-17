import type { Company } from '~/types'

// مطابقة اسم الشركة المقروء من المستند مع شركات العملاء المسجلة.
const STOP = new Set(['شركه', 'شركة', 'للتجاره', 'للتجارة', 'التجاره', 'التجارة', 'العامه', 'العامة', 'المحدوده', 'المحدودة', 'م', 'ز', 'مم', 'و', 'ال', 'ذ', 'العام', 'لل'])

export function normalizeArabic(s: string) {
  return String(s || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
}

function tokens(s: string) {
  return normalizeArabic(s).split(' ').filter(t => t.length > 1 && !STOP.has(t))
}

/** أفضل شركة مطابقة، أو null إذا لم يكن التطابق واضحاً. */
export function matchCompany(name: string, companies: Company[]): Company | null {
  const want = tokens(name)
  if (!want.length) return null
  let best: Company | null = null, bestScore = 0, second = 0
  for (const c of companies) {
    const have = tokens(c.name)
    if (!have.length) continue
    const common = have.filter(t => want.includes(t)).length
    const score = common / have.length
    if (score > bestScore) { second = bestScore; bestScore = score; best = c } else if (score > second) second = score
  }
  return bestScore >= 0.6 && bestScore - second >= 0.2 ? best : null
}
