import { useCallback, useEffect, useState } from 'react'
import { NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router'
import { api, onConnectivityChange } from './api'
import { AuthProvider, RequireAuth, useAuth, useMe } from './auth'
import { Avatar } from './components/Avatar'
import { AlertIcon, ListIcon, RepeatIcon, TallyMark, TodayIcon } from './components/icons'
import { ToastProvider } from './components/toast'
import { SkeletonList, Unavailable } from './components/ui'
import { LoginPage, RegisterPage } from './pages/AuthPages'
import HabitsPage from './pages/HabitsPage'
import ProfilePage from './pages/ProfilePage'
import MonthlyActivityPage from './pages/MonthlyActivityPage'
import SettingsPage from './pages/SettingsPage'
import TasksPage from './pages/TasksPage'
import TodayPage from './pages/TodayPage'
import WelcomePage from './pages/WelcomePage'
import { LocaleProvider, useLocale } from './i18n/LocaleProvider'
import { ReloadSignal } from './reload'

const TABS = [
  { to: '/', label: 'nav.today', Icon: TodayIcon, end: true },
  { to: '/habits', label: 'nav.habits', Icon: RepeatIcon, end: false },
  { to: '/tasks', label: 'nav.tasks', Icon: ListIcon, end: false },
] as const

export default function App() {
  return (
    <AuthProvider>
      <LocaleProvider>
        <ToastProvider>
          <AppContent />
        </ToastProvider>
      </LocaleProvider>
    </AuthProvider>
  )
}

function AppContent() {
  const { state: auth, refresh } = useAuth()
  const { t } = useLocale()
  const [online, setOnline] = useState(true)
  const [checking, setChecking] = useState(false)
  const [reloadSignal, setReloadSignal] = useState(0)

  useEffect(() => {
    let wasOnline = true
    const unsubscribe = onConnectivityChange((isOnline) => {
      setOnline(isOnline)
      if (isOnline && !wasOnline) setReloadSignal((n) => n + 1)
      wasOnline = isOnline
    })
    api.health().catch(() => {
      /* connectivity listener already updated the banner */
    })
    return unsubscribe
  }, [])

  // The first GET /me failed because the backend was down: try again once it is back.
  useEffect(() => {
    if (reloadSignal > 0 && auth.status === 'unreachable') void refresh()
  }, [reloadSignal, auth.status, refresh])

  const retry = useCallback(async () => {
    setChecking(true)
    try {
      await api.health()
      if (auth.status === 'unreachable') await refresh()
    } catch {
      /* still offline */
    } finally {
      setChecking(false)
    }
  }, [auth.status, refresh])

  const fallback =
    auth.status === 'unreachable' ? (
      <main className="main">
        <Unavailable onRetry={() => void retry()} />
      </main>
    ) : (
      <main className="main">
        <SkeletonList rows={3} />
      </main>
    )

  return (
    <ReloadSignal.Provider value={reloadSignal}>
      <div className="app">
        {!online && (
          <div className="offline-banner" role="alert">
            <AlertIcon size={18} />
            <div className="offline-banner__text">
              <strong>{t('offline.title')}</strong>
              <span>{t('offline.body')}</span>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => void retry()} disabled={checking}>
              {checking ? t('offline.checking') : t('common.retry')}
            </button>
          </div>
        )}

        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          {/* Welcome flow: full screen, no navigation. */}
          <Route
            path="/welcome"
            element={
              <RequireAuth fallback={fallback}>
                <WelcomePage />
              </RequireAuth>
            }
          />
          {/* Everything else needs a session; unknown URLs are sent to /login first,
              then back to the page that was asked for (e.g. /habits) after logging in. */}
          <Route
            element={
              <RequireAuth fallback={fallback}>
                <Shell />
              </RequireAuth>
            }
          >
            <Route index element={<TodayPage />} />
            <Route path="habits" element={<HabitsPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="me" element={<ProfilePage />} />
            <Route path="me/activity" element={<MonthlyActivityPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </div>
    </ReloadSignal.Provider>
  )
}

/** Navigation + page outlet for logged-in users. */
function Shell() {
  const user = useMe()
  const { t } = useLocale()
  // Settings lives under the profile, so keep the "Me" tab highlighted there too.
  const inSettings = useLocation().pathname.startsWith('/settings')
  // New accounts (and anyone who never finished it) answer the welcome form first.
  if (!user.onboarded) return <Navigate to="/welcome" replace />
  return (
    <>
      <nav className="tabbar" aria-label={t('nav.main')}>
        <p className="wordmark tabbar__brand" aria-hidden>
          <TallyMark size={26} />
          {t('app.name')}
        </p>
        {TABS.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `tab${isActive ? ' is-active' : ''}`}>
            <Icon size={24} />
            <span className="tab__label">{t(label)}</span>
          </NavLink>
        ))}
        <NavLink
          to="/me"
          className={({ isActive }) => `tab tab--me${isActive || inSettings ? ' is-active' : ''}`}
          aria-label={t('nav.profileOf', { name: user.display_name })}
        >
          <Avatar user={user} size={26} />
          <span className="tab__label">{t('nav.me')}</span>
          <span className="tab__name" aria-hidden>
            {user.display_name}
          </span>
        </NavLink>
      </nav>

      <main className="main">
        <Outlet />
      </main>
    </>
  )
}
