import process from 'node:process'
export default defineNuxtConfig({
  ssr: false,
  devtools: { enabled: false },
  app: {
    head: {
      htmlAttrs: { lang: 'ar', dir: 'rtl' },
      title: 'نظام تتبع معاملات طريبيل',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#0f766e' }
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' }
      ],
      script: [
        { src: '/boot-recovery.js' }
      ]
    }
  },
  runtimeConfig: {
    redisUrl: process.env.UPSTASH_REDIS_REST_URL || '',
    redisToken: process.env.UPSTASH_REDIS_REST_TOKEN || '',
    agentDeviceId: process.env.TARABIL_AGENT_DEVICE_ID || 'asycuda-office-1',
    agentDeviceToken: process.env.TARABIL_AGENT_DEVICE_TOKEN || '',
    // سر لمرة واحدة لإنشاء أول مدير نظام. يمكن حذفه من Vercel بعد التهيئة.
    bootstrapSecret: process.env.TARABIL_BOOTSTRAP_SECRET || '',
    // للتطوير المحلي على http فقط؛ لا تضبطه على Vercel.
    sessionCookieInsecure: process.env.TARABIL_SESSION_COOKIE_INSECURE === '1',
  },
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2024-11-01'
})
