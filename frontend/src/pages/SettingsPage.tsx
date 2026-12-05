import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  api,
  errorMessage,
  NetworkError,
  type AuthProvider,
  type ConnectedAccounts,
  type SessionInfo,
  type WeekStart,
} from '../api'
import { useAuth, useMe } from '../auth'
import { ChevronLeftIcon, DownloadIcon, LogoutIcon } from '../components/icons'
import { ProviderLogo, providerName, socialErrorMessage, useProviders } from '../components/SocialButtons'
import { useToast } from '../components/toast'
import { ErrorNotice, Sheet } from '../components/ui'
import { Field, FieldError, RequiredLegend } from '../forms/Field'
import { fieldErrors } from '../forms/messages'
import { checkEmail, checkNewPassword, checkUsername, isBlank } from '../forms/rules'
import { useForm } from '../forms/useForm'
import { RegionSettings } from '../onboarding/RegionSettings'

export default function SettingsPage() {
  const { logout } = useAuth()
  const navigate = useNavigate()

  return (
    <div className="page settings">
      <header className="page__head">
        <div>
          <Link to="/me" className="back-link">
            <ChevronLeftIcon size={18} /> Profile
          </Link>
          <h1>Settings</h1>
        </div>
      </header>

      <ProfileSection />
      <PreferencesSection />
      <RegionSettings />
      <ConnectedAccountsSection />
      <EmailSection />
      <PasswordSection />
      <SessionsSection />

      <SettingsCard title="Your data" description="Download your habits, history, tasks and profile as a JSON file.">
        <ExportButton />
      </SettingsCard>

      <SettingsCard title="Log out" description="End your session on this device.">
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => void logout().then(() => navigate('/login', { replace: true }))}
        >
          <LogoutIcon size={18} /> Log out
        </button>
      </SettingsCard>

      <DangerZone />
    </div>
  )
}

function SettingsCard({
  title,
  description,
  children,
  danger = false,
}: {
  title: string
  description?: string
  children: ReactNode
  danger?: boolean
}) {
  return (
    <section className={`settings-group${danger ? ' settings-group--danger' : ''}`}>
      <div className="settings-group__intro">
        <h2>{title}</h2>
        {description && <p className="hint">{description}</p>}
      </div>
      <div className="settings-group__body">{children}</div>
    </section>
  )
}

/** Toast on success; the form handles errors itself. */
function useSaved() {
  const toast = useToast()
  return (message: string) => toast({ message, kind: 'success' })
}

/* ---------- Profile ---------- */

function ProfileSection() {
  const user = useMe()
  const { setUser } = useAuth()
  const saved = useSaved()
  const form = useForm({
    initial: { display_name: user.display_name, username: user.username ?? '', bio: user.bio },
    validate: (v) => ({
      display_name: isBlank(v.display_name) ? fieldErrors.displayNameRequired : null,
      username: checkUsername(v.username),
      bio: v.bio.trim().length > 160 ? fieldErrors.tooLong(160) : null,
    }),
  })

  const submit = form.handleSubmit(
    async (v) => {
      setUser(
        await api.updateMe({
          display_name: v.display_name.trim(),
          username: v.username.trim() || null,
          bio: v.bio.trim(),
        }),
      )
      saved('Profile saved')
    },
    { status: { 409: ['username', fieldErrors.usernameTaken] } },
  )

  return (
    <SettingsCard title="Profile">
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        <Field id={form.id('display_name')} label="Display name" required error={form.errors.display_name}>
          <input type="text" {...form.input('display_name')} maxLength={50} required />
        </Field>
        <Field
          id={form.id('username')}
          label="Username"
          optional
          hint={form.errors.username ? undefined : '3–30 letters, numbers or underscores.'}
          error={form.errors.username}
        >
          {(aria) => (
            <div className="input-prefix">
              <span aria-hidden>@</span>
              <input
                type="text"
                {...form.input('username')}
                {...aria}
                onChange={(e) => form.setValue('username', e.target.value.replace(/^@/, ''))}
                maxLength={30}
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
          )}
        </Field>
        <Field
          id={form.id('bio')}
          label="Bio"
          optional
          hint={`${160 - form.values.bio.length} characters left`}
          error={form.errors.bio}
        >
          <textarea {...form.input('bio')} maxLength={160} rows={3} />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

/* ---------- Preferences: timezone, week start, reminder ---------- */

function allTimezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Europe/Madrid']
  }
}

function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

function TimezonePicker({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const zones = useMemo(() => allTimezones(), [])
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, '_')
    const list = q ? zones.filter((z) => z.toLowerCase().includes(q)) : zones
    // Keep the current value selectable even when it is filtered out.
    return list.includes(value) ? list : [value, ...list]
  }, [zones, query, value])
  const device = deviceTimezone()

  return (
    <div className="tz-picker">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search timezones (e.g. Madrid, New York)"
        aria-label="Search timezones"
      />
      <select value={value} onChange={(e) => onChange(e.target.value)} size={6} aria-label="Timezone">
        {filtered.map((z) => (
          <option key={z} value={z}>
            {z.replace(/_/g, ' ')}
          </option>
        ))}
      </select>
      <div className="tz-picker__row">
        <span className="hint">
          Selected: <strong>{value.replace(/_/g, ' ')}</strong>
        </span>
        {device && device !== value && (
          <button type="button" className="text-btn" onClick={() => onChange(device)}>
            Use my device timezone ({device.replace(/_/g, ' ')})
          </button>
        )}
      </div>
    </div>
  )
}

function PreferencesSection() {
  const user = useMe()
  const { setUser } = useAuth()
  const saved = useSaved()
  const zones = useMemo(() => allTimezones(), [])
  const form = useForm({
    initial: {
      timezone: user.timezone,
      week_starts_on: user.week_starts_on,
      reminder_enabled: user.reminder_enabled,
      reminder_time: user.reminder_time.slice(0, 5),
    },
    validate: (v) => ({
      timezone: isBlank(v.timezone)
        ? fieldErrors.timezoneRequired
        : v.timezone !== user.timezone && !zones.includes(v.timezone)
          ? fieldErrors.timezoneUnknown
          : null,
      reminder_time: v.reminder_enabled && isBlank(v.reminder_time) ? fieldErrors.reminderTimeRequired : null,
    }),
  })
  const v = form.values
  const reminderErrorId = `${form.id('reminder_time')}-error`

  const submit = form.handleSubmit(async (values) => {
    setUser(
      await api.updateMe({
        timezone: values.timezone,
        week_starts_on: values.week_starts_on,
        reminder_enabled: values.reminder_enabled,
        ...(values.reminder_time ? { reminder_time: values.reminder_time } : {}),
      }),
    )
    saved('Preferences saved')
  })

  return (
    <SettingsCard title="Preferences">
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <Field
          id={form.id('timezone')}
          label="Timezone"
          required
          group
          hint="Decides when your day starts and ends."
          error={form.errors.timezone}
        >
          <TimezonePicker value={v.timezone} onChange={(tz) => form.setValue('timezone', tz)} />
        </Field>

        <div className="field">
          <span className="field__label">Week starts on</span>
          <div className="segmented" role="radiogroup" aria-label="Week starts on">
            {([
              [0, 'Monday'],
              [6, 'Sunday'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={v.week_starts_on === value}
                className={`segmented__opt${v.week_starts_on === value ? ' is-active' : ''}`}
                onClick={() => form.setValue('week_starts_on', value as WeekStart)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">Daily reminder</span>
          <label className="switch-row switch-row--flush">
            <input
              type="checkbox"
              checked={v.reminder_enabled}
              onChange={(e) => form.setValue('reminder_enabled', e.target.checked)}
            />
            <span className="switch" aria-hidden />
            Remind me every day
          </label>
          {v.reminder_enabled && (
            <label className="inline-field">
              <span>
                at
                <span className="field__req" aria-hidden>
                  *
                </span>
              </span>
              <input
                type="time"
                {...form.input('reminder_time')}
                aria-invalid={form.errors.reminder_time ? true : undefined}
                aria-describedby={form.errors.reminder_time ? reminderErrorId : undefined}
                required
              />
            </label>
          )}
          {v.reminder_enabled && <FieldError id={reminderErrorId} message={form.errors.reminder_time} />}
          <span className="field__hint">Reminder emails aren’t sent yet. Your choice is saved for when they are.</span>
        </div>

        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? 'Saving…' : 'Save preferences'}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

/* ---------- Connected accounts (social sign-in) ---------- */

function ConnectedAccountsSection() {
  const user = useMe()
  const toast = useToast()
  const providers = useProviders()
  const [params, setParams] = useSearchParams()
  const [accounts, setAccounts] = useState<ConnectedAccounts | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setAccounts(await api.connectedAccounts())
      setError(null)
    } catch (err) {
      if (!(err instanceof NetworkError)) setError(errorMessage(err))
    }
  }, [])

  // Reload when a password is set: it changes which accounts may be disconnected.
  useEffect(() => {
    void load()
  }, [load, user.has_password])

  // Back from a provider: `?linked=google` or `?error=identity_in_use&provider=google`.
  useEffect(() => {
    const linked = params.get('linked')
    const failed = params.get('error')
    if (!linked && !failed) return
    if (linked) toast({ message: `${providerName(linked)} account connected`, kind: 'success' })
    else if (failed) setError(socialErrorMessage(failed, providerName(params.get('provider') ?? '')))
    setParams({}, { replace: true })
  }, [params, setParams, toast])

  const connect = async (provider: AuthProvider) => {
    setBusy(provider.id)
    setError(null)
    try {
      const { authorization_url } = await api.linkProvider(provider.id)
      window.location.assign(authorization_url)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(null)
    }
  }

  const disconnect = async (provider: string) => {
    setBusy(provider)
    setError(null)
    try {
      await api.unlinkProvider(provider)
      toast({ message: `${providerName(provider)} account disconnected`, kind: 'success' })
      await load()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  // Configured providers, plus any linked one that is no longer offered (so it can be removed).
  const linked = accounts?.identities ?? []
  const rows = [
    ...providers.map((p) => p.id),
    ...linked.map((i) => i.provider).filter((id) => !providers.some((p) => p.id === id)),
  ]
  const isLastMethod = accounts !== null && !accounts.has_password && linked.length <= 1

  if (accounts !== null && rows.length === 0) return null

  return (
    <SettingsCard title="Connected accounts" description="Log in with one click using another account.">
      {error && <ErrorNotice message={error} />}
      {accounts === null ? (
        <p className="hint">Loading…</p>
      ) : (
        <ul className="connected-list">
          {rows.map((id) => {
            const identity = linked.find((i) => i.provider === id)
            const provider = providers.find((p) => p.id === id)
            return (
              <li key={id} className="connected-row">
                <span className={`connected-row__logo connected-row__logo--${id}`}>
                  <ProviderLogo provider={id} size={20} />
                </span>
                <div className="connected-row__text">
                  <strong>{provider?.name ?? providerName(id)}</strong>
                  <span className="hint">{identity ? (identity.email ?? 'Connected') : 'Not connected'}</span>
                  {identity && isLastMethod && (
                    <span className="hint">Your only way to log in. Set a password before disconnecting.</span>
                  )}
                </div>
                {identity ? (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => void disconnect(id)}
                    disabled={busy !== null || isLastMethod}
                  >
                    {busy === id ? 'Disconnecting…' : 'Disconnect'}
                  </button>
                ) : (
                  provider && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => void connect(provider)}
                      disabled={busy !== null}
                    >
                      {busy === id ? 'Opening…' : 'Connect'}
                    </button>
                  )
                )}
              </li>
            )
          })}
        </ul>
      )}
    </SettingsCard>
  )
}

/* ---------- Email + password ---------- */

function EmailSection() {
  const user = useMe()
  const { setUser } = useAuth()
  const saved = useSaved()
  const form = useForm({
    initial: { email: '', password: '' },
    validate: (v) => ({
      email: checkEmail(v.email),
      password: v.password.length === 0 ? fieldErrors.currentPasswordRequired : null,
    }),
  })

  const submit = form.handleSubmit(
    async (v) => {
      setUser(await api.changeEmail(v.email.trim(), v.password))
      saved('Email updated')
      form.reset()
    },
    {
      fields: { new_email: 'email', current_password: 'password' },
      status: { 409: ['email', fieldErrors.emailTaken], 400: ['password', fieldErrors.currentPasswordWrong] },
    },
  )

  if (!user.has_password) {
    return (
      <SettingsCard title="Email" description={`Your account email is ${user.email}.`}>
        <p className="hint">To change it, set a password below first.</p>
      </SettingsCard>
    )
  }

  return (
    <SettingsCard title="Email" description={`You log in with ${user.email}.`}>
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        <Field id={form.id('email')} label="New email" required error={form.errors.email}>
          <input type="email" autoComplete="email" {...form.input('email')} required />
        </Field>
        <Field id={form.id('password')} label="Current password" required error={form.errors.password}>
          <input type="password" autoComplete="current-password" {...form.input('password')} required />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? 'Saving…' : 'Change email'}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

function PasswordSection() {
  const user = useMe()
  const { setUser } = useAuth()
  const saved = useSaved()
  // Accounts created with Google/Apple/Facebook have no password until they set one.
  const setting = !user.has_password
  const form = useForm({
    initial: { current: '', next: '', confirm: '' },
    validate: (v) => ({
      current: !setting && v.current.length === 0 ? fieldErrors.currentPasswordRequired : null,
      next: checkNewPassword(v.next, fieldErrors.newPasswordRequired),
      confirm:
        v.confirm.length === 0
          ? fieldErrors.confirmPasswordRequired
          : v.confirm !== v.next
            ? fieldErrors.passwordsDontMatch
            : null,
    }),
  })

  const submit = form.handleSubmit(
    async (v) => {
      await api.changePassword(setting ? '' : v.current, v.next)
      if (setting) {
        setUser(await api.me())
        saved('Password set. You can now also log in with your email.')
      } else {
        saved('Password changed. Other devices were signed out.')
      }
      form.reset()
    },
    {
      fields: { current_password: 'current', new_password: 'next' },
      status: { 400: ['current', fieldErrors.currentPasswordWrong] },
    },
  )

  return (
    <SettingsCard
      title="Password"
      description={
        setting
          ? 'You log in with a connected account. Set a password to also log in with your email.'
          : 'Changing it signs you out on every other device.'
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        {!setting && (
          <Field id={form.id('current')} label="Current password" required error={form.errors.current}>
            <input type="password" autoComplete="current-password" {...form.input('current')} required />
          </Field>
        )}
        <Field
          id={form.id('next')}
          label="New password"
          required
          hint={form.errors.next ? undefined : 'At least 8 characters.'}
          error={form.errors.next}
        >
          <input type="password" autoComplete="new-password" {...form.input('next')} minLength={8} required />
        </Field>
        <Field id={form.id('confirm')} label="Repeat new password" required error={form.errors.confirm}>
          <input type="password" autoComplete="new-password" {...form.input('confirm')} required />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? 'Saving…' : setting ? 'Set password' : 'Change password'}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

/* ---------- Sessions ---------- */

/** "Chrome on Windows" from a user-agent string (best effort). */
function describeUserAgent(ua: string): string {
  if (!ua) return 'Unknown device'
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(ua)
        ? 'iOS'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null
  if (browser && os) return `${browser} on ${os}`
  return browser ?? os ?? ua.split(/[\s/]/)[0] ?? 'Unknown device'
}

function describeLastSeen(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 10 * 60_000) return 'Active now'
  return `Last active ${new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
}

function SessionsSection() {
  const toast = useToast()
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setSessions(await api.sessions())
      setError(null)
    } catch (err) {
      if (!(err instanceof NetworkError)) setError(errorMessage(err))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const revoke = async (s: SessionInfo) => {
    try {
      await api.revokeSession(s.id)
      toast({ message: 'Device signed out', kind: 'success' })
      await load()
    } catch (err) {
      toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  const revokeOthers = async () => {
    try {
      await api.revokeOtherSessions()
      toast({ message: 'Signed out everywhere else', kind: 'success' })
      await load()
    } catch (err) {
      toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  const others = sessions?.filter((s) => !s.current).length ?? 0

  return (
    <SettingsCard title="Active sessions" description="Devices where you’re logged in.">
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      {sessions === null ? (
        <p className="hint">Loading sessions…</p>
      ) : (
        <ul className="session-list">
          {sessions.map((s) => (
            <li key={s.id} className="session-row">
              <div className="session-row__text">
                <strong>
                  {describeUserAgent(s.user_agent)}
                  {s.current && <span className="tag">This device</span>}
                </strong>
                <span className="hint">{describeLastSeen(s.last_seen_at)}</span>
                <span className="hint">
                  Signed in {new Date(s.created_at).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                </span>
              </div>
              {!s.current && (
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => void revoke(s)}>
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others > 0 && (
        <div className="button-row">
          <button type="button" className="btn btn--secondary" onClick={() => void revokeOthers()}>
            Sign out everywhere else
          </button>
        </div>
      )}
    </SettingsCard>
  )
}

/* ---------- Export ---------- */

function ExportButton() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const download = async () => {
    setBusy(true)
    try {
      const data = await api.exportData()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `habit-tracker-export-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      toast({ message: errorMessage(err), kind: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" className="btn btn--secondary" onClick={() => void download()} disabled={busy}>
      <DownloadIcon size={18} /> {busy ? 'Preparing…' : 'Export my data'}
    </button>
  )
}

/* ---------- Danger zone ---------- */

function DangerZone() {
  const user = useMe()
  // Accounts without a password confirm by typing their email instead.
  const byEmail = !user.has_password
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const form = useForm({
    initial: { password: '' },
    validate: (v) => ({
      password:
        v.password.trim().length === 0
          ? byEmail
            ? fieldErrors.deleteEmailRequired
            : fieldErrors.deletePasswordRequired
          : null,
    }),
  })

  const close = () => {
    setOpen(false)
    form.reset()
  }

  const submit = form.handleSubmit(
    async (v) => {
      await api.deleteAccount(byEmail ? { email: v.password.trim() } : { password: v.password })
      await logout().catch(() => undefined)
      navigate('/register', { replace: true })
    },
    {
      status: {
        400: ['password', byEmail ? fieldErrors.deleteEmailWrong : fieldErrors.currentPasswordWrong],
      },
    },
  )

  return (
    <SettingsCard
      title="Delete account"
      description="Removes your habits, history, tasks and photo for good. Export your data first if you want a copy."
      danger
    >
      <div className="button-row">
        <button type="button" className="btn btn--danger" onClick={() => setOpen(true)}>
          Delete my account
        </button>
      </div>
      <Sheet title="Delete your account?" open={open} onClose={close}>
        <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
          <p>
            This permanently deletes everything: habits, streaks, points, tasks and your profile. It can’t be undone.
            You can export your data first.
          </p>
          <Field
            id={form.id('password')}
            label={byEmail ? `Type your email (${user.email}) to confirm` : 'Type your password to confirm'}
            required
            error={form.errors.password}
          >
            <input
              type={byEmail ? 'email' : 'password'}
              autoComplete={byEmail ? 'off' : 'current-password'}
              {...form.input('password')}
              required
            />
          </Field>
          {form.formError && <ErrorNotice message={form.formError} />}
          <div className="button-row">
            <button type="button" className="btn btn--secondary" onClick={close} disabled={form.submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn--danger" disabled={form.submitting}>
              {form.submitting ? 'Deleting…' : 'Delete my account'}
            </button>
          </div>
        </form>
      </Sheet>
    </SettingsCard>
  )
}
