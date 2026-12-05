import type { ReactNode } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { api } from '../api'
import { useAuth, type LoginRedirectState } from '../auth'
import { TallyMark } from '../components/icons'
import { providerName, SocialButtons, socialErrorMessage, useProviders } from '../components/SocialButtons'
import { ErrorNotice } from '../components/ui'
import { Field, RequiredLegend } from '../forms/Field'
import { fieldErrors, formErrors } from '../forms/messages'
import { checkEmail, checkNewPassword, isBlank } from '../forms/rules'
import { useForm } from '../forms/useForm'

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
  const form = useForm({
    initial: { email: '', password: '' },
    validate: (v) => ({
      email: checkEmail(v.email),
      password: v.password.length === 0 ? fieldErrors.passwordRequired : null,
    }),
  })
  const socialError = useSocialError()
  const providers = useProviders()

  // Logged in (already, or just now): leave the auth page.
  if (user) return <Navigate to={target} replace />

  const submit = form.handleSubmit(
    async (v) => {
      setUser(await api.login({ email: v.email.trim(), password: v.password }))
    },
    // Don't say which half was wrong.
    { status: { 401: formErrors.badCredentials } },
  )

  return (
    <AuthShell title="Log in" subtitle="Pick up today’s list where you left it.">
      {socialError && !form.formError && <ErrorNotice message={socialError} />}
      <SocialButtons providers={providers} next={target} />
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        <Field id={form.id('email')} label="Email" required error={form.errors.email}>
          <input type="email" autoComplete="email" {...form.input('email')} required autoFocus />
        </Field>
        <Field id={form.id('password')} label="Password" required error={form.errors.password}>
          <input type="password" autoComplete="current-password" {...form.input('password')} required />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <button type="submit" className="btn btn--primary btn--block" disabled={form.submitting}>
          {form.submitting ? 'Logging in…' : 'Log in'}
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
  const form = useForm({
    initial: { display_name: '', email: '', password: '' },
    validate: (v) => ({
      display_name: isBlank(v.display_name) ? fieldErrors.nameRequired : null,
      email: checkEmail(v.email),
      password: checkNewPassword(v.password),
    }),
  })
  const providers = useProviders()

  // Logged in (already, or just now): leave the auth page.
  if (user) return <Navigate to={target} replace />

  const submit = form.handleSubmit(
    async (v) => {
      setUser(await api.register({ email: v.email.trim(), password: v.password, display_name: v.display_name.trim() }))
    },
    { status: { 409: ['email', fieldErrors.emailTaken] } },
  )

  return (
    <AuthShell title="Create your account" subtitle="Track a few habits, tick them off each day, and watch the tally grow.">
      <SocialButtons providers={providers} next={target} />
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        <Field id={form.id('display_name')} label="Your name" required error={form.errors.display_name}>
          <input type="text" autoComplete="name" {...form.input('display_name')} maxLength={50} required autoFocus />
        </Field>
        <Field id={form.id('email')} label="Email" required error={form.errors.email}>
          <input type="email" autoComplete="email" {...form.input('email')} required />
        </Field>
        <Field
          id={form.id('password')}
          label="Password"
          required
          hint={form.errors.password ? undefined : 'At least 8 characters.'}
          error={form.errors.password}
        >
          <input type="password" autoComplete="new-password" {...form.input('password')} minLength={8} required />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <button type="submit" className="btn btn--primary btn--block" disabled={form.submitting}>
          {form.submitting ? 'Creating account…' : 'Create account'}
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
