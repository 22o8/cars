<script setup lang="ts">

const route = useRoute()
const { currentUser, roleTitle, canOpen } = useAuth()
const { tenant, logout } = useSession()
// إعادة تحميل كاملة بعد الخروج تمسح بيانات الشركة من الذاكرة.
const push = usePush()
onMounted(() => { void push.check() })
async function signOut(){ await push.disableOnLogout(); await logout(); window.location.assign('/login') }
async function enablePush(){ const ok = await push.enable(); if(!ok && push.state.value==='denied') alert('الإشعارات مرفوضة في إعدادات المتصفح لهذا الموقع. فعّلها من إعدادات المتصفح.') }

const theme = useState<'light'|'dark'>('ui-theme', () => 'light')
const mobileMenuOpen = ref(false)

function applyTheme(value:'light'|'dark') {
  theme.value = value
  if (import.meta.client) {
    document.documentElement.dataset.theme = value
    localStorage.setItem('tarabil.ui.theme', value)
  }
}
function toggleTheme(){ applyTheme(theme.value === 'light' ? 'dark' : 'light') }

onMounted(() => {
  const saved = localStorage.getItem('tarabil.ui.theme')
  applyTheme(saved === 'dark' ? 'dark' : 'light')
})

const adminNav = [
  { to: '/', path: '/', label: 'الرئيسية', icon: '⌂' },
  { to: '/transactions', path: '/transactions', label: 'ساحة العمل', icon: '▤' },
  { to: '/unified-procedure', path: '/unified-procedure', label: 'رقم الإجراء الموحد', icon: '#' },
  { to: '/asycuda', path: '/asycuda', label: 'الأسكودة', icon: 'A' },
  { to: '/archive', path: '/archive', label: 'الأرشفة', icon: '▣' },
  { to: '/settings/companies', path: '/settings/companies', label: 'الشركات', icon: '◫' },
  { to: '/server-check', path: '/server-check', label: 'فحص سيرفر الأسيكودا', icon: '⚡' },
  { to: '/settings/fees', path: '/settings/fees', label: 'الحسابات', icon: '€' },
  { to: '/users', path: '/users', label: 'الموظفون', icon: '♙' },
  { to: '/platform', path: '/platform', label: 'لوحة الإدارة', icon: '★' }
]

const nav = computed(() => adminNav.filter(item => canOpen(item.path)))

function isActive(path:string) {
  return route.path === path || (path !== '/' && route.path.startsWith(path))
}

const mobilePrimary = computed(() => {
  return nav.value.slice(0, 4)
})

const mobilePageTitle = computed(() => {
  const active = nav.value.find(item => isActive(item.path))
  if (active) return active.label
  if (route.path.startsWith('/transactions/')) return 'تفاصيل المعاملة'
  if (route.path.startsWith('/unified-procedure/')) return 'تفاصيل الطلب'
  return 'طريبيل'
})

function closeMobileMenu(){ mobileMenuOpen.value = false }

watch(() => route.fullPath, closeMobileMenu)
watch(mobileMenuOpen, (open) => {
  if (!import.meta.client) return
  document.documentElement.classList.toggle('mobile-menu-open', open)
})


onBeforeUnmount(() => {
  if (import.meta.client) document.documentElement.classList.remove('mobile-menu-open')
})
</script>

<template>
  <div class="shell shell-v2">
    <aside class="sidebar sidebar-v2 desktop-sidebar">
      <div class="brand brand-v2">
        <div class="brand-mark">ط</div>
        <div class="brand-copy"><b>طريبيل</b><small>متابعة المعاملات</small></div>
        <span class="brand-live"><i></i> مباشر</span>
      </div>
      <div class="nav-caption">التنقل</div>
      <nav class="side-nav">
        <NuxtLink v-for="n in nav" :key="n.to" :to="n.to" :class="{active: isActive(n.path)}">
          <span class="nav-icon">{{n.icon}}</span><span class="nav-label">{{n.label}}</span><span class="nav-arrow">‹</span>
        </NuxtLink>
      </nav>
      <div class="sidebar-tools">
        <button class="theme-toggle" type="button" :aria-label="theme==='light'?'تفعيل الوضع الداكن':'تفعيل الوضع الفاتح'" @click="toggleTheme">
          <span class="theme-toggle-icon">{{ theme==='light' ? '◐' : '☀' }}</span>
          <span><b>{{ theme==='light' ? 'الوضع الداكن' : 'الوضع الفاتح' }}</b><small>تغيير مظهر النظام</small></span>
        </button>
      </div>
      <div class="userbox userbox-v2">
        <div class="user-meta"><div class="user-avatar">{{currentUser.name?.slice(0,1) || 'م'}}</div><div><b>{{currentUser.name}}</b><small>{{ roleTitle }}</small></div></div>
        <small v-if="tenant">{{ tenant.name }} · {{ tenant.code }}</small>
        <button v-if="push.state.value==='off'" class="btn mini push-btn" type="button" :disabled="push.busy.value" @click="enablePush">🔔 تفعيل الإشعارات</button>
        <small v-else-if="push.state.value==='on'" class="push-on">🔔 الإشعارات مفعلة</small>
        <button class="btn ghost mini logout-btn" type="button" @click="signOut">تسجيل الخروج</button>
      </div>
    </aside>

    <section class="workspace">
      <header class="mobile-appbar">
        <button class="mobile-menu-trigger" type="button" aria-label="فتح القائمة" @click="mobileMenuOpen = true">
          <span></span><span></span><span></span>
        </button>
        <div class="mobile-appbar-title">
          <small>{{ roleTitle }}</small>
          <b>{{ mobilePageTitle }}</b>
        </div>
        <button class="mobile-theme-toggle" type="button" :aria-label="theme==='light'?'الوضع الداكن':'الوضع الفاتح'" @click="toggleTheme">{{ theme==='light' ? '◐' : '☀' }}</button>
      </header>

      <main class="main"><div class="content-wrap"><slot /></div></main>

      <nav class="mobile-bottom-nav" aria-label="التنقل السريع">
        <NuxtLink v-for="n in mobilePrimary" :key="n.to" :to="n.to" :class="{active: isActive(n.path)}">
          <span class="mobile-bottom-icon">{{n.icon}}</span>
          <small>{{ n.label === 'رقم الإجراء الموحد' ? 'الإجراء' : n.label }}</small>
        </NuxtLink>
        <button type="button" :class="{active: mobileMenuOpen}" @click="mobileMenuOpen = true">
          <span class="mobile-bottom-icon more-icon">•••</span>
          <small>المزيد</small>
        </button>
      </nav>
    </section>

    <Transition name="drawer-fade">
      <button v-if="mobileMenuOpen" class="mobile-drawer-backdrop" type="button" aria-label="إغلاق القائمة" @click="closeMobileMenu"></button>
    </Transition>
    <Transition name="drawer-slide">
      <aside v-if="mobileMenuOpen" class="mobile-drawer" aria-label="القائمة الرئيسية">
        <div class="mobile-drawer-head">
          <div class="mobile-drawer-brand">
            <div class="brand-mark">ط</div>
            <div><b>طريبيل</b><small>متابعة المعاملات</small></div>
          </div>
          <button type="button" class="drawer-close" aria-label="إغلاق القائمة" @click="closeMobileMenu">×</button>
        </div>

        <div class="mobile-drawer-user">
          <div class="user-avatar">{{currentUser.name?.slice(0,1) || 'م'}}</div>
          <div><b>{{currentUser.name}}</b><small>{{ roleTitle }}</small></div>
          <span class="drawer-online"><i></i> متصل</span>
        </div>

        <nav class="mobile-drawer-nav">
          <NuxtLink v-for="n in nav" :key="n.to" :to="n.to" :class="{active: isActive(n.path)}">
            <span class="drawer-nav-icon">{{n.icon}}</span>
            <span>{{n.label}}</span>
            <span class="drawer-chevron">‹</span>
          </NuxtLink>
        </nav>

        <div class="mobile-drawer-tools">
          <button type="button" @click="toggleTheme">
            <span class="drawer-tool-icon">{{ theme==='light' ? '◐' : '☀' }}</span>
            <span><b>{{ theme==='light' ? 'الوضع الداكن' : 'الوضع الفاتح' }}</b><small>المظهر الحالي: {{ theme==='light' ? 'فاتح' : 'داكن' }}</small></span>
          </button>
          <button v-if="push.state.value==='off'" type="button" :disabled="push.busy.value" @click="enablePush">
            <span class="drawer-tool-icon">🔔</span>
            <span><b>تفعيل الإشعارات</b><small>لتصلك المعاملات الجديدة على الهاتف</small></span>
          </button>
          <div v-else-if="push.state.value==='ios-install'" class="push-hint">لتصلك الإشعارات على iPhone: اضغط زر المشاركة ثم "إضافة إلى الشاشة الرئيسية"، وافتح طريبيل من أيقونته.</div>
          <button type="button" @click="signOut">
            <span class="drawer-tool-icon">⇥</span>
            <span><b>تسجيل الخروج</b><small v-if="tenant">{{ tenant.name }}</small></span>
          </button>
        </div>
      </aside>
    </Transition>
  </div>
</template>
