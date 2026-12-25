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
        { name: 'theme-color', content: '#0f766e' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'طريبيل' }
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
        { rel: 'icon', type: 'image/png', href: '/icon-192.png' }
      ],
      script: [
        { src: '/splash.js?v=2' },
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
    // مفتاح Anthropic لسكنر المستندات (على الخادم فقط).
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
    scanModel: process.env.TARABIL_SCAN_MODEL || 'claude-haiku-5-5',
    // نموذج أقوى يُستخدم تلقائياً فقط للصفحات التي يقرأها السريع فارغة (منافيست مائل/باهت).
    scanModelStrong: process.env.TARABIL_SCAN_MODEL_STRONG || 'claude-sonnet-5-5',
    // إشعارات الهاتف: اختيارية؛ بدونها تُنشأ المفاتيح تلقائياً وتُحفظ في Redis.
    vapidPublicKey: process.env.TARABIL_VAPID_PUBLIC_KEY || '',
    vapidPrivateKey: process.env.TARABIL_VAPID_PRIVATE_KEY || '',
    // سر Vercel Cron للأرشيف اليومي.
    cronSecret: process.env.CRON_SECRET || '',
    vapidSubject: process.env.TARABIL_VAPID_SUBJECT || 'mailto:admin@example.com',
    // للتطوير المحلي على http فقط؛ لا تضبطه على Vercel.
    sessionCookieInsecure: process.env.TARABIL_SESSION_COOKIE_INSECURE === '1',
  },
  css: ['~/assets/css/main.css'],
  compatibilityDate: '2024-11-01'
})
