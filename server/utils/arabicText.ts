// كتابة نص عربي/مختلط في PDF.
// نربط الحروف العربية بأشكالها الجاهزة (Presentation Forms) لأن ربط مكتبة الخط غير موثوق،
// ومكتبة الخط (fontkit داخل pdf-lib) تعكس اتجاه المقطع العربي بنفسها،
// لذلك نقسم النص إلى مقاطع حسب الاتجاه (Unicode Bidi) ونرتب المقاطع بصرياً من اليسار لليمين،
// ونعطي كل مقطع نصه المنطقي كما هو.
import bidiFactory from 'bidi-js'
import reshaper from 'arabic-persian-reshaper'

const shaper = (reshaper as any).ArabicShaper || (reshaper as any).default?.ArabicShaper

const bidi = (bidiFactory as any)()

const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' }

export interface TextRun { text: string; rtl: boolean }

export function visualRuns(input: unknown): TextRun[] {
  const plain = String(input ?? '').replace(/[\u0000-\u001f\u2066-\u2069]/g, ' ')
  if (!plain) return []
  // الأرقام المركبة (تواريخ، تسلسلات، أرقام بفواصل) تبقى كتلة واحدة من اليسار لليمين.
  const s = plain.replace(/\d[\d\-\/:.,]*\d/g, m => '\u2066' + m + '\u2069')
  const { levels } = bidi.getEmbeddingLevels(s, 'rtl') as { levels: Uint8Array }
  const runs: { text: string; level: number }[] = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\u2066' || s[i] === '\u2069') continue
    const lv = levels[i]!
    const last = runs[runs.length - 1]
    if (last && last.level === lv) last.text += s[i]
    else runs.push({ text: s[i]!, level: lv })
  }
  // قاعدة L2: من أعلى مستوى إلى 1 اعكس كل تسلسل مقاطع مستواه >= المستوى الحالي.
  const max = Math.max(...runs.map(r => r.level))
  for (let lv = max; lv >= 1; lv--) {
    for (let i = 0; i < runs.length;) {
      if (runs[i]!.level >= lv) {
        let j = i; while (j + 1 < runs.length && runs[j + 1]!.level >= lv) j++
        const part = runs.slice(i, j + 1).reverse(); runs.splice(i, j - i + 1, ...part); i = j + 1
      } else i++
    }
  }
  // قاعدة L4: الأقواس في المقطع العربي تُعكس (مثل "(تصدير)") لأن الخط لا يعكسها.
  const mirror = (t: string) => t.replace(/[()[\]{}<>«»]/g, c => MIRROR[c] || c)
  return runs.map(r => ({ text: r.level % 2 === 1 ? mirror(/[\u0600-\u06FF]/.test(r.text) ? shaper.convertArabic(r.text) : r.text) : r.text, rtl: r.level % 2 === 1 }))
}
