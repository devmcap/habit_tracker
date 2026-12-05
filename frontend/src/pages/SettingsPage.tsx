import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  api,
  NetworkError,
  type AuthProvider,
  type ConnectedAccounts,
  type SessionInfo,
} from '../api'
import { useAuth, useMe } from '../auth'
import { ChevronLeftIcon, DownloadIcon, LogoutIcon } from '../components/icons'
import { ProviderLogo, providerName, socialErrorMessage, useProviders } from '../components/SocialButtons'
import { useToast } from '../components/toast'
import { ErrorNotice, Sheet } from '../components/ui'
import { Field, FieldError, RequiredLegend } from '../forms/Field'
import { fieldErrors } from '../forms/messages'
import { MIN_PASSWORD, checkEmail, checkNewPassword, checkUsername, isBlank } from '../forms/rules'
import { useForm } from '../forms/useForm'
import { useDocumentTitle, useLocale, type Localizer } from '../i18n/LocaleProvider'
import { RegionSettings } from '../onboarding/RegionSettings'

export default function SettingsPage() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const { t } = useLocale()
  useDocumentTitle('settings.title')
  const { week_starts_on: weekStart } = useMe()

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
      <RegionSettings />
      <PreferencesSection key={weekStart} />
      <ConnectedAccountsSection />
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

/** Toast on success; the form handles errors itself. */
function useSaved() {
  const toast = useToast()
  return (message: string) => toast({ message, kind: 'success' })
}

/* ---------- Profile ---------- */

function ProfileSection() {
  const { t } = useLocale()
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
      saved(t('settings.profileSaved'))
    },
    { status: { 409: ['username', fieldErrors.usernameTaken] } },
  )

  return (
    <SettingsCard title={t('settings.profileTitle')}>
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        <Field id={form.id('display_name')} label={t('settings.displayName')} required error={form.errors.display_name}>
          <input type="text" {...form.input('display_name')} maxLength={50} required />
        </Field>
        <Field
          id={form.id('username')}
          label={t('settings.username')}
          optional
          hint={form.errors.username ? undefined : t('settings.usernameHint')}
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
          label={t('settings.bio')}
          optional
          hint={t('settings.charsLeft', { count: 160 - form.values.bio.length })}
          error={form.errors.bio}
        >
          <textarea {...form.input('bio')} maxLength={160} rows={3} />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? t('common.saving') : t('settings.saveProfile')}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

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
  const l = useLocale()
  const { t } = l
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
    saved(t('settings.preferencesSaved'))
  })

  return (
    <SettingsCard title={t('settings.preferencesTitle')}>
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <Field
          id={form.id('timezone')}
          label={t('settings.timezone')}
          required
          group
          hint={t('settings.timezoneHint')}
          error={form.errors.timezone}
        >
          <TimezonePicker value={v.timezone} onChange={(tz) => form.setValue('timezone', tz)} />
        </Field>

        <div className="field">
          <span className="field__label">{t('settings.weekStart')}</span>
          <div className="segmented" role="radiogroup" aria-label={t('settings.weekStart')}>
            {([0, 4, 5, 6] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={v.week_starts_on === value}
                className={`segmented__opt${v.week_starts_on === value ? ' is-active' : ''}`}
                onClick={() => form.setValue('week_starts_on', value)}
              >
                {l.capitalize(l.weekday(value, 'long'))}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field__label">{t('settings.reminder')}</span>
          <label className="switch-row switch-row--flush">
            <input
              type="checkbox"
              checked={v.reminder_enabled}
              onChange={(e) => form.setValue('reminder_enabled', e.target.checked)}
            />
            <span className="switch" aria-hidden />
            {t('settings.remindMe')}
          </label>
          {v.reminder_enabled && (
            <label className="inline-field">
              <span>
                {t('settings.reminderAt')}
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
          <span className="field__hint">{t('settings.reminderHint')}</span>
        </div>

        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? t('common.saving') : t('settings.savePreferences')}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

/* ---------- Connected accounts (social sign-in) ---------- */

function ConnectedAccountsSection() {
  const { t, errorMessage } = useLocale()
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
  }, [errorMessage])

  // Reload when a password is set: it changes which accounts may be disconnected.
  useEffect(() => {
    void load()
  }, [load, user.has_password])

  // Back from a provider: `?linked=google` or `?error=identity_in_use&provider=google`.
  useEffect(() => {
    const linked = params.get('linked')
    const failed = params.get('error')
    if (!linked && !failed) return
    if (linked) toast({ message: t('social.linked', { provider: providerName(linked) }), kind: 'success' })
    else if (failed) setError(socialErrorMessage(failed, providerName(params.get('provider') ?? ''), t))
    setParams({}, { replace: true })
  }, [params, setParams, toast, t])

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
      toast({ message: t('social.unlinked', { provider: providerName(provider) }), kind: 'success' })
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
    <SettingsCard title={t('social.title')} description={t('social.description')}>
      {error && <ErrorNotice message={error} />}
      {accounts === null ? (
        <p className="hint">{t('social.loading')}</p>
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
                  <span className="hint">{identity ? (identity.email ?? t('social.connected')) : t('social.notConnected')}</span>
                  {identity && isLastMethod && (
                    <span className="hint">{t('social.onlyMethod')}</span>
                  )}
                </div>
                {identity ? (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => void disconnect(id)}
                    disabled={busy !== null || isLastMethod}
                  >
                    {busy === id ? t('social.disconnecting') : t('social.disconnect')}
                  </button>
                ) : (
                  provider && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => void connect(provider)}
                      disabled={busy !== null}
                    >
                      {busy === id ? t('social.opening') : t('social.connect')}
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
  const { t } = useLocale()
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
      saved(t('settings.emailSaved'))
      form.reset()
    },
    {
      fields: { new_email: 'email', current_password: 'password' },
      status: { 409: ['email', fieldErrors.emailTaken], 400: ['password', fieldErrors.currentPasswordWrong] },
    },
  )

  if (!user.has_password) {
    return (
      <SettingsCard title={t('common.email')} description={t('settings.socialEmail', { email: user.email })}>
        <p className="hint">{t('settings.socialEmailHint')}</p>
      </SettingsCard>
    )
  }

  return (
    <SettingsCard title={t('common.email')} description={t('settings.emailDescription', { email: user.email })}>
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        <Field id={form.id('email')} label={t('settings.newEmail')} required error={form.errors.email}>
          <input type="email" autoComplete="email" {...form.input('email')} required />
        </Field>
        <Field id={form.id('password')} label={t('settings.currentPassword')} required error={form.errors.password}>
          <input type="password" autoComplete="current-password" {...form.input('password')} required />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? t('common.saving') : t('settings.changeEmail')}
          </button>
        </div>
      </form>
    </SettingsCard>
  )
}

function PasswordSection() {
  const { t } = useLocale()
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
        saved(t('settings.passwordSet'))
      } else {
        saved(t('settings.passwordSaved'))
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
      title={t('common.password')}
      description={
        setting
          ? t('settings.setPasswordHint')
          : t('settings.passwordDescription')
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
        <RequiredLegend />
        {!setting && (
          <Field id={form.id('current')} label={t('settings.currentPassword')} required error={form.errors.current}>
            <input type="password" autoComplete="current-password" {...form.input('current')} required />
          </Field>
        )}
        <Field
          id={form.id('next')}
          label={t('settings.newPassword')}
          required
          hint={form.errors.next ? undefined : t('auth.passwordHint')}
          error={form.errors.next}
        >
          <input type="password" autoComplete="new-password" {...form.input('next')} minLength={MIN_PASSWORD} required />
        </Field>
        <Field id={form.id('confirm')} label={t('settings.repeatPassword')} required error={form.errors.confirm}>
          <input type="password" autoComplete="new-password" {...form.input('confirm')} required />
        </Field>
        {form.formError && <ErrorNotice message={form.formError} />}
        <div className="button-row">
          <button type="submit" className="btn btn--primary" disabled={form.submitting}>
            {form.submitting ? t('common.saving') : setting ? t('settings.setPassword') : t('settings.changePassword')}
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
  const { t } = useLocale()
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
        <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
          <p>
            {t('settings.deleteConfirmBody')}
          </p>
          <Field
            id={form.id('password')}
            label={byEmail ? t('settings.deleteEmailLabel', { email: user.email }) : t('settings.deletePasswordLabel')}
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
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn--danger" disabled={form.submitting}>
              {form.submitting ? t('settings.deleteBusy') : t('settings.deleteButton')}
            </button>
          </div>
        </form>
      </Sheet>
    </SettingsCard>
  )
}
