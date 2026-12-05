import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  api,
  ApiError,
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

/** Small helper for "saving / error" state shared by the section forms. */
function useSubmit() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      toast({ message: success, kind: 'success' })
      return true
    } catch (err) {
      setError(errorMessage(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

/* ---------- Profile ---------- */

function ProfileSection() {
  const user = useMe()
  const { setUser } = useAuth()
  const [displayName, setDisplayName] = useState(user.display_name)
  const [username, setUsername] = useState(user.username ?? '')
  const [bio, setBio] = useState(user.bio)
  const { busy, error, run } = useSubmit()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setUser(await api.updateMe({ display_name: displayName.trim(), username: username.trim() || null, bio: bio.trim() }))
    }, 'Profile saved')
  }

  return (
    <SettingsCard title="Profile">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">Display name</span>
          <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={50} required />
        </label>
        <label className="field">
          <span className="field__label">Username</span>
          <div className="input-prefix">
            <span aria-hidden>@</span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/^@/, ''))}
              placeholder="optional"
              maxLength={30}
              pattern="[A-Za-z0-9_]{3,30}"
              title="3–30 letters, numbers or underscores"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <span className="field__hint">3–30 letters, numbers or underscores.</span>
        </label>
        <label className="field">
          <span className="field__label">Bio</span>
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} rows={3} />
          <span className="field__hint">{160 - bio.length} characters left</span>
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save profile'}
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
  const [timezone, setTimezone] = useState(user.timezone)
  const [weekStartsOn, setWeekStartsOn] = useState<WeekStart>(user.week_starts_on)
  const [reminderEnabled, setReminderEnabled] = useState(user.reminder_enabled)
  const [reminderTime, setReminderTime] = useState(user.reminder_time.slice(0, 5))
  const { busy, error, run } = useSubmit()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setUser(
        await api.updateMe({
          timezone,
          week_starts_on: weekStartsOn,
          reminder_enabled: reminderEnabled,
          reminder_time: reminderTime,
        }),
      )
    }, 'Preferences saved')
  }

  return (
    <SettingsCard title="Preferences">
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span className="field__label">Timezone</span>
          <span className="field__hint">Decides when your day starts and ends.</span>
          <TimezonePicker value={timezone} onChange={setTimezone} />
        </div>

        <div className="field">
          <span className="field__label">Week starts on</span>
          <div className="segmented" role="radiogroup" aria-label="Week starts on">
            {([
              [0, 'Monday'],
              [6, 'Sunday'],
            ] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={weekStartsOn === v}
                className={`segmented__opt${weekStartsOn === v ? ' is-active' : ''}`}
                onClick={() => setWeekStartsOn(v)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">Daily reminder</span>
          <label className="switch-row switch-row--flush">
            <input type="checkbox" checked={reminderEnabled} onChange={(e) => setReminderEnabled(e.target.checked)} />
            <span className="switch" aria-hidden />
            Remind me every day
          </label>
          {reminderEnabled && (
            <label className="inline-field">
              <span>at</span>
              <input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} required />
            </label>
          )}
          <span className="field__hint">Reminder emails aren’t sent yet. Your choice is saved for when they are.</span>
        </div>

        {error && <ErrorNotice message={error} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save preferences'}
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
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run } = useSubmit()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(async () => {
      setUser(await api.changeEmail(email.trim(), password))
    }, 'Email updated')
    if (ok) {
      setEmail('')
      setPassword('')
    }
  }

  if (!user.has_password) {
    return (
      <SettingsCard title="Email" description={`Your account email is ${user.email}.`}>
        <p className="hint">To change it, set a password below first.</p>
      </SettingsCard>
    )
  }

  return (
    <SettingsCard title="Email" description={`You log in with ${user.email}.`}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field__label">New email</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field__label">Current password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Saving…' : 'Change email'}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

function PasswordSection() {
  const user = useMe()
  const { setUser } = useAuth()
  // Accounts created with Google/Apple/Facebook have no password until they set one.
  const setting = !user.has_password
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const { busy, error, run } = useSubmit()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)
    if (next.length < 8) return setLocalError('The new password needs at least 8 characters.')
    if (next !== confirm) return setLocalError('The new passwords don’t match.')
    const ok = await run(
      async () => {
        await api.changePassword(setting ? '' : current, next)
        if (setting) setUser(await api.me())
      },
      setting ? 'Password set. You can now also log in with your email.' : 'Password changed. Other devices were signed out.',
    )
    if (ok) {
      setCurrent('')
      setNext('')
      setConfirm('')
    }
  }

  return (
    <SettingsCard
      title="Password"
      description={
        setting
          ? 'You log in with a connected account. Set a password to also log in with your email.'
          : 'Changing it signs you out on every other device.'
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        {!setting && (
          <label className="field">
            <span className="field__label">Current password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
          </label>
        )}
        <label className="field">
          <span className="field__label">New password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            minLength={8}
            required
          />
        </label>
        <label className="field">
          <span className="field__label">Repeat new password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </label>
        {(localError ?? error) && <ErrorNotice message={(localError ?? error)!} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Saving…' : setting ? 'Set password' : 'Change password'}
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
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setOpen(false)
    setPassword('')
    setError(null)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.deleteAccount(byEmail ? { email: password.trim() } : { password })
      await logout().catch(() => undefined)
      navigate('/register', { replace: true })
    } catch (err) {
      const wrong = byEmail ? 'That isn’t your account email.' : 'That password isn’t right.'
      setError(err instanceof ApiError && err.status === 400 ? wrong : errorMessage(err))
      setBusy(false)
    }
  }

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
        <form className="form" onSubmit={(e) => void submit(e)}>
          <p>
            This permanently deletes everything: habits, streaks, points, tasks and your profile. It can’t be undone.
            You can export your data first.
          </p>
          <label className="field">
            <span className="field__label">
              {byEmail ? `Type your email (${user.email}) to confirm` : 'Type your password to confirm'}
            </span>
            <input
              type={byEmail ? 'email' : 'password'}
              autoComplete={byEmail ? 'off' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          {error && <ErrorNotice message={error} />}
          <div className="button-row">
            <button type="button" className="btn btn--secondary" onClick={close} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn--danger" disabled={busy || password.length === 0}>
              {busy ? 'Deleting…' : 'Delete my account'}
            </button>
          </div>
        </form>
      </Sheet>
    </SettingsCard>
  )
}
