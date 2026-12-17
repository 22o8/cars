// تفعيل إشعارات الهاتف لهذا الجهاز. على iPhone يجب إضافة الموقع إلى الشاشة الرئيسية أولاً.
function urlB64ToUint8Array(b64: string) {
  const pad = '='.repeat((4 - b64.length % 4) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

export function usePush() {
  const state = useState<'unknown' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'>('push.state', () => 'unknown')
  const busy = ref(false)

  async function check() {
    if (!import.meta.client) return
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
    const standalone = (window.matchMedia?.('(display-mode: standalone)').matches) || (navigator as any).standalone === true
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { state.value = ios && !standalone ? 'ios-install' : 'unsupported'; return }
    if (Notification.permission === 'denied') { state.value = 'denied'; return }
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = reg ? await reg.pushManager.getSubscription() : null
      state.value = sub && Notification.permission === 'granted' ? 'on' : 'off'
      // إعادة ربط الاشتراك بالحساب الحالي (قد يتغير المستخدم على نفس الجهاز)
      if (sub && state.value === 'on') await $fetch('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } }).catch(() => {})
    } catch { state.value = 'off' }
  }

  async function enable() {
    busy.value = true
    try {
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') { state.value = perm === 'denied' ? 'denied' : 'off'; return false }
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      await navigator.serviceWorker.ready
      const { publicKey } = await $fetch<{ publicKey: string }>('/api/push/key')
      let sub = await reg.pushManager.getSubscription()
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(publicKey) })
      await $fetch('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } })
      state.value = 'on'
      return true
    } catch (e) { console.warn('[push] enable failed', e); state.value = 'off'; return false }
    finally { busy.value = false }
  }

  async function disableOnLogout() {
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = reg ? await reg.pushManager.getSubscription() : null
      if (sub) { await $fetch('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe() }
    } catch {}
  }

  return { state, busy, check, enable, disableOnLogout }
}
