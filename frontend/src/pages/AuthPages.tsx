import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { api, ApiError, errorMessage } from '../api'
import { useAuth, type LoginRedirectState } from '../auth'
import { TallyMark } from '../components/icons'
import { providerName, SocialButtons, socialErrorMessage, useProviders } from '../components/SocialButtons'
import { ErrorNotice } from '../components/ui'

/** Error from a failed provider redirect (`/login?error=access_denied&provider=google`). */
function useSocialError(): string | null {
  const [params] = useSearchParams()
  const code = params.get('error')
  return code ? socialErrorMessage(code, providerName(params.get('provider') ?? '')) : null
}

/** Where to go once logged in: the page that sent us here (e.g. /habits), or Today. */
function useRedirectTarget(): string {
  const from = (useLocation().state as LoginRedirectState | null)?.from
  return from && !from.startsWith('/login') && !from.startsWith('/register') ? from : '/'
}

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth__inner">
        <p className="wordmark auth__brand">
          <TallyMark size={28} />
          Streaks
        </p>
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
  const socialError = useSocialError()
  const [error, setError] = useState<string | null>(socialError)
  const providers = useProviders()

  // Logged in (already, or just now): leave the auth page.
  if (user) return <Navigate to={target} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setUser(await api.login({ email: email.trim(), password }))
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'That email and password don’t match. Try again.' : errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell title="Log in" subtitle="Pick up today’s list where you left it.">
      {error && error === socialError && <ErrorNotice message={error} />}
      <SocialButtons providers={providers} next={target} />
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">Email</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        <label className="field">
          <span className="field__label">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && error !== socialError && <ErrorNotice message={error} />}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <p className="auth__switch">
        New here?{' '}
        <Link to="/register" state={location.state}>
          Create an account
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
  const providers = useProviders()

  // Logged in (already, or just now): leave the auth page.
  if (user) return <Navigate to={target} replace />

  const tooShort = password.length > 0 && password.length < 8

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) {
      setError('Your password needs at least 8 characters.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      setUser(await api.register({ email: email.trim(), password, display_name: displayName.trim() }))
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? 'There’s already an account with this email. Try logging in instead.'
          : errorMessage(err),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell title="Create your account" subtitle="Track a few habits, tick them off each day, and watch the tally grow.">
      <SocialButtons providers={providers} next={target} />
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">Your name</span>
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
          <span className="field__label">Email</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field__label">Password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={8}
            required
          />
          <span className={`field__hint${tooShort ? ' field__hint--error' : ''}`}>At least 8 characters.</span>
        </label>
        {error && <ErrorNotice message={error} />}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className="auth__switch">
        Already have an account?{' '}
        <Link to="/login" state={location.state}>
          Log in
        </Link>
      </p>
    </AuthShell>
  )
}
