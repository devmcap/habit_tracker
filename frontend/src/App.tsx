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
import SettingsPage from './pages/SettingsPage'
import TasksPage from './pages/TasksPage'
import TodayPage from './pages/TodayPage'
import WelcomePage from './pages/WelcomePage'
import { ReloadSignal } from './reload'

const TABS = [
  { to: '/', label: 'Today', Icon: TodayIcon, end: true },
  { to: '/habits', label: 'Habits', Icon: RepeatIcon, end: false },
  { to: '/tasks', label: 'Tasks', Icon: ListIcon, end: false },
] as const

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </AuthProvider>
  )
}

function AppContent() {
  const { state: auth, refresh } = useAuth()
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
              <strong>Can’t reach the server.</strong>
              <span>Check that the backend is running on port 8000.</span>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => void retry()} disabled={checking}>
              {checking ? 'Checking…' : 'Retry'}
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
  // Settings lives under the profile, so keep the "Me" tab highlighted there too.
  const inSettings = useLocation().pathname.startsWith('/settings')
  // New accounts (and anyone who never finished it) answer the welcome form first.
  if (!user.onboarded) return <Navigate to="/welcome" replace />
  return (
    <>
      <nav className="tabbar" aria-label="Main">
        <p className="wordmark tabbar__brand" aria-hidden>
          <TallyMark size={26} />
          Streaks
        </p>
        {TABS.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `tab${isActive ? ' is-active' : ''}`}>
            <Icon size={24} />
            <span className="tab__label">{label}</span>
          </NavLink>
        ))}
        <NavLink
          to="/me"
          className={({ isActive }) => `tab tab--me${isActive || inSettings ? ' is-active' : ''}`}
          aria-label={`Profile: ${user.display_name}`}
        >
          <Avatar user={user} size={26} />
          <span className="tab__label">Me</span>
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
