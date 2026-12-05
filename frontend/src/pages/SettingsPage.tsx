import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, ApiError, NetworkError, type SessionInfo, type WeekStart } from '../api'
import { useAuth, useMe } from '../auth'
import { ChevronLeftIcon, DownloadIcon, LogoutIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { ErrorNotice, Sheet } from '../components/ui'
import { LanguageSwitcher } from '../i18n/LanguageSwitcher'
import { COUNTRIES, detectRegion } from '../i18n/locale'
import { useDocumentTitle, useLocale, type Localizer } from '../i18n/LocaleProvider'

export default function SettingsPage() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const { t } = useLocale()
  useDocumentTitle('settings.title')

  return (
    <div className="page settings">
      <header className="page__head">
        <div>
          <Link to="/me" className="back-link">
            <ChevronLeftIcon size={18} /> {t('settings.back')}
          </Link>
          <h1>{t('settings.title')}</h1>
        </div>
      </header>

      <ProfileSection />
      <LanguageSection />
      <PreferencesSection />
      <EmailSection />
      <PasswordSection />
      <SessionsSection />

      <SettingsCard title={t('settings.dataTitle')} description={t('settings.dataDescription')}>
        <ExportButton />
      </SettingsCard>

      <SettingsCard title={t('settings.logoutTitle')} description={t('settings.logoutDescription')}>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => void logout().then(() => navigate('/login', { replace: true }))}
        >
          <LogoutIcon size={18} /> {t('settings.logout')}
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
  const { errorMessage } = useLocale()
  const [busy, setBusy] = useState(false)
  const [rawError, setError] = useState<unknown>(null)
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      toast({ message: success, kind: 'success' })
      return true
    } catch (err) {
      setError(err)
      return false
    } finally {
      setBusy(false)
    }
  }
  // Translated at render time, so a language switch also updates a visible error.
  const error = rawError == null ? null : errorMessage(rawError)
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
  const { t } = useLocale()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setUser(await api.updateMe({ display_name: displayName.trim(), username: username.trim() || null, bio: bio.trim() }))
    }, t('settings.profileSaved'))
  }

  return (
    <SettingsCard title={t('settings.profileTitle')}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">{t('settings.displayName')}</span>
          <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={50} required />
        </label>
        <label className="field">
          <span className="field__label">{t('settings.username')}</span>
          <div className="input-prefix">
            <span aria-hidden>@</span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/^@/, ''))}
              placeholder={t('settings.usernamePlaceholder')}
              maxLength={30}
              pattern="[A-Za-z0-9_]{3,30}"
              title={t('settings.usernameRule')}
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <span className="field__hint">{t('settings.usernameHint')}</span>
        </label>
        <label className="field">
          <span className="field__label">{t('settings.bio')}</span>
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} rows={3} />
          <span className="field__hint">{t('settings.charsLeft', { count: 160 - bio.length })}</span>
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? t('common.saving') : t('settings.saveProfile')}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

/* ---------- Language and region ---------- */

function regionNames(language: string): (code: string) => string {
  try {
    const names = new Intl.DisplayNames([language], { type: 'region' })
    return (code) => names.of(code) ?? code
  } catch {
    return (code) => code
  }
}

function LanguageSection() {
  const l = useLocale()
  const { t, language, region, regionChosen, setCountry, errorMessage } = l
  const toast = useToast()
  const nameOf = useMemo(() => regionNames(language), [language])
  const countries = useMemo(() => {
    // Keep a country chosen elsewhere (e.g. onboarding) selectable even if it isn't in the short list.
    const codes = region && regionChosen && !COUNTRIES.includes(region) ? [...COUNTRIES, region] : COUNTRIES
    return codes.map((code) => ({ code, name: nameOf(code) })).sort((a, b) => a.name.localeCompare(b.name, language))
  }, [nameOf, language, region, regionChosen])
  const detected = detectRegion()
  const onError = (err: unknown) => toast({ message: errorMessage(err), kind: 'error' })

  // A day above 12 so the preview shows the day/month order unambiguously.
  const sample = new Date(2026, 11, 31)
  const preview = t('settings.regionPreview', {
    date: l.date(sample, { year: 'numeric', month: '2-digit', day: '2-digit' }),
    number: l.number(1234.5),
  })

  return (
    <SettingsCard title={t('settings.languageTitle')} description={t('settings.languageDescription')}>
      <div className="form">
        <div className="field">
          <span className="field__label">{t('settings.language')}</span>
          <LanguageSwitcher onError={onError} />
        </div>
        <label className="field">
          <span className="field__label">{t('settings.region')}</span>
          <select
            value={regionChosen && region ? region : ''}
            onChange={(e) => {
              const next = e.target.value || null
              setCountry(next).then(() => toast({ message: t('settings.regionSaved'), kind: 'success' }), onError)
            }}
          >
            <option value="">
              {detected
                ? t('settings.regionAutomatic', { region: nameOf(detected) })
                : t('settings.regionAutomaticUnknown')}
            </option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          <span className="field__hint">{preview}</span>
        </label>
      </div>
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
  const { t, rich } = useLocale()

  return (
    <div className="tz-picker">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('settings.timezoneSearch')}
        aria-label={t('settings.timezoneSearchLabel')}
      />
      <select value={value} onChange={(e) => onChange(e.target.value)} size={6} aria-label={t('settings.timezone')}>
        {filtered.map((z) => (
          <option key={z} value={z}>
            {z.replace(/_/g, ' ')}
          </option>
        ))}
      </select>
      <div className="tz-picker__row">
        <span className="hint">{rich('settings.timezoneSelected', { zone: value.replace(/_/g, ' ') })}</span>
        {device && device !== value && (
          <button type="button" className="text-btn" onClick={() => onChange(device)}>
            {t('settings.timezoneUseDevice', { zone: device.replace(/_/g, ' ') })}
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
  const l = useLocale()
  const { t } = l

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
    }, t('settings.preferencesSaved'))
  }

  return (
    <SettingsCard title={t('settings.preferencesTitle')}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span className="field__label">{t('settings.timezone')}</span>
          <span className="field__hint">{t('settings.timezoneHint')}</span>
          <TimezonePicker value={timezone} onChange={setTimezone} />
        </div>

        <div className="field">
          <span className="field__label">{t('settings.weekStart')}</span>
          <div className="segmented" role="radiogroup" aria-label={t('settings.weekStart')}>
            {([0, 6] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={weekStartsOn === v}
                className={`segmented__opt${weekStartsOn === v ? ' is-active' : ''}`}
                onClick={() => setWeekStartsOn(v)}
              >
                {l.capitalize(l.weekday(v, 'long'))}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">{t('settings.reminder')}</span>
          <label className="switch-row switch-row--flush">
            <input type="checkbox" checked={reminderEnabled} onChange={(e) => setReminderEnabled(e.target.checked)} />
            <span className="switch" aria-hidden />
            {t('settings.remindMe')}
          </label>
          {reminderEnabled && (
            <label className="inline-field">
              <span>{t('settings.reminderAt')}</span>
              <input type="time" lang={l.locale} value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} required />
            </label>
          )}
          <span className="field__hint">{t('settings.reminderHint')}</span>
        </div>

        {error && <ErrorNotice message={error} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? t('common.saving') : t('settings.savePreferences')}
          </button>
        </div>
      </form>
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
  const { t } = useLocale()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ok = await run(async () => {
      setUser(await api.changeEmail(email.trim(), password))
    }, t('settings.emailSaved'))
    if (ok) {
      setEmail('')
      setPassword('')
    }
  }

  return (
    <SettingsCard title={t('settings.emailTitle')} description={t('settings.emailDescription', { email: user.email })}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field__label">{t('settings.newEmail')}</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="field">
          <span className="field__label">{t('settings.currentPassword')}</span>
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
            {busy ? t('common.saving') : t('settings.changeEmail')}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

function PasswordSection() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const { busy, error, run } = useSubmit()
  const { t } = useLocale()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)
    if (next.length < 8) return setLocalError(t('settings.passwordTooShort'))
    if (next !== confirm) return setLocalError(t('settings.passwordMismatch'))
    const ok = await run(() => api.changePassword(current, next), t('settings.passwordSaved'))
    if (ok) {
      setCurrent('')
      setNext('')
      setConfirm('')
    }
  }

  return (
    <SettingsCard title={t('settings.passwordTitle')} description={t('settings.passwordDescription')}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field__label">{t('settings.currentPassword')}</span>
          <input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            required
          />
        </label>
        <label className="field">
          <span className="field__label">{t('settings.newPassword')}</span>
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
          <span className="field__label">{t('settings.repeatPassword')}</span>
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
            {busy ? t('common.saving') : t('settings.changePassword')}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

/* ---------- Sessions ---------- */

/** "Chrome on Windows" from a user-agent string (best effort). */
function describeUserAgent(ua: string, t: Localizer['t']): string {
  if (!ua) return t('settings.unknownDevice')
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
  if (browser && os) return t('settings.browserOnOs', { browser, os })
  return browser ?? os ?? ua.split(/[\s/]/)[0] ?? t('settings.unknownDevice')
}

function describeLastSeen(iso: string, l: Localizer): string {
  const diff = Date.now() - new Date(iso).getTime()
  if (diff < 10 * 60_000) return l.t('settings.activeNow')
  return l.t('settings.lastActive', { date: l.date(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' }) })
}

function SessionsSection() {
  const toast = useToast()
  const l = useLocale()
  const { t, errorMessage } = l
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null)
  const [error, setError] = useState<unknown>(null)

  const load = useCallback(async () => {
    try {
      setSessions(await api.sessions())
      setError(null)
    } catch (err) {
      if (!(err instanceof NetworkError)) setError(err)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const revoke = async (s: SessionInfo) => {
    try {
      await api.revokeSession(s.id)
      toast({ message: t('settings.signedOut'), kind: 'success' })
      await load()
    } catch (err) {
      toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  const revokeOthers = async () => {
    try {
      await api.revokeOtherSessions()
      toast({ message: t('settings.signedOutOthers'), kind: 'success' })
      await load()
    } catch (err) {
      toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  const others = sessions?.filter((s) => !s.current).length ?? 0

  return (
    <SettingsCard title={t('settings.sessionsTitle')} description={t('settings.sessionsDescription')}>
      {error != null && <ErrorNotice message={errorMessage(error)} onRetry={() => void load()} />}
      {sessions === null ? (
        <p className="hint">{t('settings.sessionsLoading')}</p>
      ) : (
        <ul className="session-list">
          {sessions.map((s) => (
            <li key={s.id} className="session-row">
              <div className="session-row__text">
                <strong>
                  {describeUserAgent(s.user_agent, t)}
                  {s.current && <span className="tag">{t('settings.thisDevice')}</span>}
                </strong>
                <span className="hint">{describeLastSeen(s.last_seen_at, l)}</span>
                <span className="hint">
                  {t('settings.signedIn', { date: l.date(new Date(s.created_at), { dateStyle: 'medium' }) })}
                </span>
              </div>
              {!s.current && (
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => void revoke(s)}>
                  {t('settings.signOut')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others > 0 && (
        <div className="button-row">
          <button type="button" className="btn btn--secondary" onClick={() => void revokeOthers()}>
            {t('settings.signOutOthers')}
          </button>
        </div>
      )}
    </SettingsCard>
  )
}

/* ---------- Export ---------- */

function ExportButton() {
  const toast = useToast()
  const { t, errorMessage } = useLocale()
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
      <DownloadIcon size={18} /> {busy ? t('settings.exportBusy') : t('settings.export')}
    </button>
  )
}

/* ---------- Danger zone ---------- */

function DangerZone() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { t, errorMessage } = useLocale()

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
      await api.deleteAccount(password)
      await logout().catch(() => undefined)
      navigate('/register', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError && err.status === 400 ? t('settings.deleteWrongPassword') : errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <SettingsCard
      title={t('settings.deleteTitle')}
      description={t('settings.deleteDescription')}
      danger
    >
      <div className="button-row">
        <button type="button" className="btn btn--danger" onClick={() => setOpen(true)}>
          {t('settings.deleteButton')}
        </button>
      </div>
      <Sheet title={t('settings.deleteConfirmTitle')} open={open} onClose={close}>
        <form className="form" onSubmit={(e) => void submit(e)}>
          <p>{t('settings.deleteConfirmBody')}</p>
          <label className="field">
            <span className="field__label">{t('settings.deletePasswordLabel')}</span>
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
            <button type="button" className="btn btn--secondary" onClick={close} disabled={busy}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn--danger" disabled={busy || password.length === 0}>
              {busy ? t('settings.deleteBusy') : t('settings.deleteButton')}
            </button>
          </div>
        </form>
      </Sheet>
    </SettingsCard>
  )
}
