import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { api, ApiError } from '../api'
import { useAuth, type LoginRedirectState } from '../auth'
import { TallyMark } from '../components/icons'
import { ErrorNotice } from '../components/ui'
import { LanguageSwitcher } from '../i18n/LanguageSwitcher'
import { useDocumentTitle, useLocale } from '../i18n/LocaleProvider'

/** Where to go once logged in: the page that sent us here (e.g. /habits), or Today. */
function useRedirectTarget(): string {
  const from = (useLocation().state as LoginRedirectState | null)?.from
  return from && !from.startsWith('/login') && !from.startsWith('/register') ? from : '/'
}

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { t } = useLocale()
  return (
    <div className="auth">
      <div className="auth__inner">
        <div className="auth__top">
          <p className="wordmark auth__brand">
            <TallyMark size={28} />
            {t('app.name')}
          </p>
          <LanguageSwitcher compact />
        </div>
        <h1 className="auth__title">{title}</h1>
        <p className="auth__subtitle">{subtitle}</p>
        {children}
      </div>
    </div>
  )
}

export function LoginPage() {
  const { user, setUser } = useAuth()
  const location = useLocation()
  const target = useRedirectTarget()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { t, errorMessage } = useLocale()
  useDocumentTitle('auth.loginTitle')

  // Logged in (already, or just now): leave the auth page.
  if (user) return <Navigate to={target} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setUser(await api.login({ email: email.trim(), password }))
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('auth.badCredentials') : errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell title={t('auth.loginTitle')} subtitle={t('auth.loginSubtitle')}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">{t('common.email')}</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        <label className="field">
          <span className="field__label">{t('common.password')}</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <ErrorNotice message={error} />}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? t('auth.loginBusy') : t('auth.loginSubmit')}
        </button>
      </form>
      <p className="auth__switch">
        {t('auth.newHere')}{' '}
        <Link to="/register" state={location.state}>
          {t('auth.createAccountLink')}
        </Link>
      </p>
    </AuthShell>
  )
}

export function RegisterPage() {
  const { user, setUser } = useAuth()
  const location = useLocation()
  const target = useRedirectTarget()
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { t, errorMessage } = useLocale()
  useDocumentTitle('auth.registerTitle')

  // Logged in (already, or just now): leave the auth page.
  if (user) return <Navigate to={target} replace />

  const tooShort = password.length > 0 && password.length < 8

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) {
      setError(t('auth.passwordTooShort'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      setUser(await api.register({ email: email.trim(), password, display_name: displayName.trim() }))
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? t('auth.emailTaken')
          : errorMessage(err),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell title={t('auth.registerTitle')} subtitle={t('auth.registerSubtitle')}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">{t('auth.yourName')}</span>
          <input
            type="text"
            autoComplete="name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={50}
            required
            autoFocus
          />
        </label>
        <label className="field">
          <span className="field__label">{t('common.email')}</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field__label">{t('common.password')}</span>
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
          <span className={`field__hint${tooShort ? ' field__hint--error' : ''}`}>{t('auth.passwordHint')}</span>
        </label>
        {error && <ErrorNotice message={error} />}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? t('auth.registerBusy') : t('auth.registerSubmit')}
        </button>
      </form>
      <p className="auth__switch">
        {t('auth.haveAccount')}{' '}
        <Link to="/login" state={location.state}>
          {t('auth.loginLink')}
        </Link>
      </p>
    </AuthShell>
  )
}
