<script setup lang="ts">
// فحص سيرفر الأسيكودا: من خادم النظام ومن جهاز المستخدم، مع شاشة تيرمنال متحركة.
const TARGET = 'https://asy.mof.gov.iq/aw/'
type Line = { t: string; cls?: string }
const open = ref(false), phase = ref<'idle' | 'intro' | 'run' | 'done'>('idle')
const lines = ref<Line[]>([])
const progress = ref(0)
const result = ref<any>(null)
const browser = ref<{ ok: boolean; ms: number } | null>(null)
const history = ref<any[]>([])
let alive = true
onBeforeUnmount(() => { alive = false })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function type(t: string, cls = '', speed = 14) {
  const line = reactive<Line>({ t: '', cls }); lines.value.push(line)
  for (const ch of t) { if (!alive) return; line.t += ch; await sleep(speed) }
}

async function browserProbe() {
  const started = performance.now()
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 12000)
  try { await fetch(TARGET + '?_=' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal }); return { ok: true, ms: Math.round(performance.now() - started) } }
  catch { return { ok: false, ms: Math.round(performance.now() - started) } }
  finally { clearTimeout(timer) }
}

const verdict = computed(() => {
  if (!result.value || !browser.value) return null
  const srv = result.value.best?.ok, dev = browser.value.ok
  if (srv && dev) return { cls: result.value.verdict === 'slow' ? 'warn' : 'ok', title: result.value.verdict === 'slow' ? 'السيرفر يعمل لكنه بطيء' : 'سيرفر الأسيكودا يعمل', text: result.value.verdict === 'slow' ? 'الاستجابة بطيئة؛ قد تتأخر العمليات.' : 'الاتصال سليم من خادم النظام ومن جهازك.' }
  if (!srv && dev) return { cls: 'warn', title: 'السيرفر يصل من جهازك', text: 'خادم النظام (خارج العراق) لم يصل إليه، لكنه يعمل من شبكتك. غالباً السيرفر يعمل ومحجوب عن الخارج.' }
  if (srv && !dev) return { cls: 'warn', title: 'السيرفر يعمل لكن لا يصل من شبكتك', text: 'المشكلة غالباً في إنترنت جهازك أو الشبكة المحلية.' }
  if (result.value.verdict === 'error') return { cls: 'bad', title: 'السيرفر يستجيب بخطأ داخلي', text: `رمز الحالة ${result.value.best.status}. السيرفر يعمل جزئياً وفيه مشكلة من جهتهم.` }
  return { cls: 'bad', title: 'سيرفر الأسيكودا متوقف', text: result.value.best?.error?.text || 'لا يستجيب من خادم النظام ولا من جهازك.' }
})

async function run() {
  open.value = true; phase.value = 'intro'; lines.value = []; result.value = null; browser.value = null; progress.value = 0
  await sleep(1900)
  if (!alive) return
  phase.value = 'run'
  await type('$ 22o8 check --target asy.mof.gov.iq/aw', 'cmd', 12)
  const server = $fetch('/api/server-check', { cache: 'no-store' as any }).catch((e: any) => ({ verdict: 'down', best: { ok: false, status: 0, ms: 0, error: { text: e?.data?.statusMessage || 'تعذر تشغيل الفحص' } } }))
  const device = browserProbe()
  await type('› جاري الاتصال من خادم النظام…', 'dim')
  await type('› جاري الاتصال من جهازك…', 'dim')
  const tick = setInterval(() => { progress.value = Math.min(92, progress.value + Math.random() * 9) }, 180)
  const [s, d] = await Promise.all([server, device])
  clearInterval(tick); progress.value = 100
  result.value = s; browser.value = d
  const b: any = (s as any).best || {}
  await type(b.ok ? `✓ خادم النظام: استجاب خلال ${b.ms} ملي ثانية (رمز ${b.status})` : `✗ خادم النظام: ${b.error?.text || `رمز ${b.status}`}`, b.ok ? 'ok' : 'bad')
  await type(d.ok ? `✓ جهازك: السيرفر وصل خلال ${d.ms} ملي ثانية` : '✗ جهازك: لم يصل إلى السيرفر', d.ok ? 'ok' : 'bad')
  phase.value = 'done'
  history.value.unshift({ at: new Date(), title: verdict.value?.title, cls: verdict.value?.cls })
  history.value = history.value.slice(0, 5)
}
const art: string[] = [
  ' ███   ███          ███ ',
  '█   █ █   █        █   █',
  '   █     █   ███    ███ ',
  '  █     █   █   █  █   █',
  '█████ █████  ███    ███ '
]
</script>

<template>
  <section class="ops-page">
    <header class="ops-header"><div><div class="eyebrow">أدوات</div><h1>فحص سيرفر الأسيكودا</h1><p>يفحص هل سيرفر الأسيكودا <span class="ltr-field">asy.mof.gov.iq</span> يعمل الآن.</p></div></header>
    <section class="card card-v2 check-start">
      <button class="check-btn" type="button" @click="run"><span>⚡</span><b>فحص</b></button>
      <p>الفحص يتم من خادم النظام ومن جهازك معاً حتى تعرف أين المشكلة.</p>
      <div v-if="history.length" class="check-history"><div v-for="(h, i) in history" :key="i" :class="h.cls"><b>{{ h.title }}</b><small>{{ h.at.toLocaleTimeString('ar-IQ') }}</small></div></div>
    </section>

    <Teleport to="body">
      <div v-if="open" class="term-backdrop" @click.self="phase === 'done' && (open = false)">
        <div class="term">
          <div class="term-bar"><i></i><i></i><i></i><span>22o8 — asycuda-check</span><button type="button" @click="open = false">×</button></div>
          <div class="term-body" dir="ltr">
            <div class="term-art" :class="{ small: phase !== 'intro' }" aria-label="22o8">
              <div v-for="(row, r) in art" :key="r" class="term-art-row"><span v-for="(ch, c) in row.split('')" :key="c" :style="{ animationDelay: (c * 28 + r * 60) + 'ms' }" :class="{ px: ch !== ' ' }">{{ ch === ' ' ? '\u00a0' : '█' }}</span></div>
              <div class="term-sub">22o8 · network probe</div>
            </div>
            <template v-if="phase !== 'intro'">
              <div v-for="(l, i) in lines" :key="i" class="term-line" :class="l.cls" :dir="l.cls === 'cmd' ? 'ltr' : 'rtl'">{{ l.t }}</div>
              <div v-if="phase === 'run'" class="term-progress"><span :style="{ width: progress + '%' }"></span></div>
              <div v-if="phase === 'done' && verdict" class="term-result" :class="verdict.cls" dir="rtl">
                <b>{{ verdict.cls === 'ok' ? '●' : verdict.cls === 'warn' ? '▲' : '■' }} {{ verdict.title }}</b>
                <p>{{ verdict.text }}</p>
                <small>وقت الفحص: {{ new Date(result.checkedAt || Date.now()).toLocaleString('ar-IQ') }}</small>
              </div>
              <div v-if="phase === 'done'" class="term-actions" dir="rtl"><button type="button" @click="run">إعادة الفحص</button><button type="button" @click="open = false">إغلاق</button></div>
              <span v-if="phase === 'run'" class="term-cursor">▌</span>
            </template>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
</template>
