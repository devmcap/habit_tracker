import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router'
import { api, apiUrl, NetworkError, type ActivityDay, type Stats } from '../api'
import { useAuth, useMe } from '../auth'
import { Avatar } from '../components/Avatar'
import { CameraIcon, SettingsIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { ErrorNotice, Sheet, SkeletonList, Unavailable } from '../components/ui'
import { orderedWeekdays, parseLocalISODate } from '../dates'
import { useDocumentTitle, useLocale } from '../i18n/LocaleProvider'
import { squareAvatar, type ProcessedImage } from '../image'
import { useReloadSignal } from '../reload'

export default function ProfilePage() {
  const user = useMe()
  const reloadSignal = useReloadSignal()
  const [stats, setStats] = useState<Stats | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const l = useLocale()
  const { t, errorMessage } = l
  useDocumentTitle('profile.title')

  const load = useCallback(async () => {
    try {
      setStats(await api.stats())
      setFailed(false)
      setError(null)
    } catch (err) {
      setFailed(err instanceof NetworkError)
      setError(err instanceof NetworkError ? null : err)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadSignal])

  const memberSince = l.date(new Date(user.created_at), { month: 'long', year: 'numeric' })

  return (
    <div className="page profile">
      <header className="profile__head">
        <AvatarEditor />
        <div className="profile__id">
          <h1 className="profile__name">{user.display_name}</h1>
          {user.username && <p className="profile__handle">@{user.username}</p>}
          {user.bio && <p className="profile__bio">{user.bio}</p>}
          <p className="profile__since">{t('profile.memberSince', { date: memberSince })}</p>
        </div>
        <Link to="/settings" className="btn btn--secondary profile__settings">
          <SettingsIcon size={18} /> {t('profile.settings')}
        </Link>
      </header>

      {error != null && <ErrorNotice message={errorMessage(error)} onRetry={() => void load()} />}

      {stats === null ? (
        failed ? <Unavailable onRetry={() => void load()} /> : <SkeletonList rows={3} />
      ) : (
        <>
          <section className="block" aria-labelledby="profile-record">
            <div className="block__head">
              <h2 id="profile-record">{t('profile.record')}</h2>
            </div>
            <div className="record">
              <p className="record__lead">
                <span className="record__lead-value">{l.number(stats.total_points)}</span>
                <span className="record__lead-label">{t('profile.pointsLead', { count: stats.total_points })}</span>
              </p>
              <dl className="ledger">
                <LedgerRow
                  label={t('profile.bestStreak')}
                  value={t('common.days', { count: stats.best_streak_ever?.length ?? 0 })}
                  note={stats.best_streak_ever?.habit_name}
                />
                <LedgerRow label={t('profile.perfectDays')} value={l.number(stats.perfect_days)} />
                <LedgerRow label={t('profile.checkins')} value={l.number(stats.total_completions)} />
                <LedgerRow
                  label={t('profile.activeHabits')}
                  value={l.number(stats.habits_active)}
                  note={stats.habits_archived > 0 ? t('profile.archivedCount', { count: stats.habits_archived }) : undefined}
                />
                <LedgerRow label={t('profile.tasksDone')} value={l.number(stats.tasks_done)} />
              </dl>
            </div>
          </section>
        </>
      )}
      <section className="block" aria-labelledby="profile-activity">
        <div className="block__head profile-activity__head">
          <h2 id="profile-activity">{t('profile.activity')}</h2>
          {stats && <span className="block__meta">{t('profile.lastYear')}</span>}
          <Link to="/me/activity" className="btn btn--secondary btn--sm">
            {t('activity.viewChart')}
          </Link>
        </div>
        {stats && <Heatmap days={stats.activity} weekStartsOn={l.weekStartsOn} />}
      </section>
    </div>
  )
}

function LedgerRow({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="ledger__row">
      <dt>
        {label}
        {note && <span className="ledger__note">{note}</span>}
      </dt>
      <dd>{value}</dd>
    </div>
  )
}

/* ---------- Avatar: pick → crop/resize → preview → upload ---------- */

function AvatarEditor() {
  const user = useMe()
  const { setUser } = useAuth()
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [photoPanel, setPhotoPanel] = useState<'actions' | 'view' | null>(null)
  const [pending, setPending] = useState<(ProcessedImage & { url: string }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const { t, errorMessage } = useLocale()
  const focusPhoto = useCallback((image: HTMLImageElement | null) => image?.focus(), [])

  // Free the preview object URL when it is replaced or the editor unmounts.
  useEffect(() => () => {
    if (pending) URL.revokeObjectURL(pending.url)
  }, [pending])

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // allow picking the same file again
    if (!file) return
    setError(null)
    try {
      const processed = await squareAvatar(file)
      setPending({ ...processed, url: URL.createObjectURL(processed.blob) })
    } catch (err) {
      toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  const save = async () => {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      setUser(await api.uploadAvatar(pending.blob, pending.filename))
      setPending(null)
      toast({ message: t('profile.photoUpdated'), kind: 'success' })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    try {
      setUser(await api.removeAvatar())
      toast({ message: t('profile.photoRemoved'), kind: 'success' })
    } catch (err) {
      if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  return (
    <div className="avatar-editor">
      <button
        type="button"
        className="avatar-editor__pick"
        onClick={() => {
          if (user.avatar_url) setPhotoPanel('actions')
          else inputRef.current?.click()
        }}
        aria-label={t(user.avatar_url ? 'profile.photoActions' : 'profile.addPhoto')}
        aria-haspopup={user.avatar_url ? 'dialog' : undefined}
      >
        <Avatar user={user} size={88} />
        <span className="avatar-editor__badge" aria-hidden>
          <CameraIcon size={16} />
        </span>
      </button>
      {user.avatar_url && (
        <button type="button" className="text-btn avatar-editor__remove" onClick={() => void remove()}>
          {t('profile.removePhoto')}
        </button>
      )}
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pick(e)} />

      <Sheet
        title={t(photoPanel === 'view' ? 'profile.photo' : 'profile.photoActions')}
        open={photoPanel !== null && Boolean(user.avatar_url)}
        onClose={() => setPhotoPanel(null)}
      >
        {photoPanel === 'view' && user.avatar_url ? (
          <img
            className="avatar-editor__photo"
            src={apiUrl(user.avatar_url)}
            alt={t('profile.photo')}
            tabIndex={-1}
            ref={focusPhoto}
          />
        ) : (
          <div className="button-row">
            <button type="button" className="btn btn--secondary" onClick={() => setPhotoPanel('view')}>
              {t('profile.viewPhoto')}
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setPhotoPanel(null)
                inputRef.current?.click()
              }}
            >
              {t('profile.changePhoto')}
            </button>
          </div>
        )}
      </Sheet>

      <Sheet title={t('profile.newPhoto')} open={pending !== null} onClose={() => setPending(null)}>
        {pending && (
          <div className="form">
            <div className="avatar-preview">
              <Avatar user={user} size={160} src={pending.url} />
              <p className="hint">{t('profile.cropHint')}</p>
            </div>
            {error != null && <ErrorNotice message={errorMessage(error)} />}
            <div className="button-row">
              <button type="button" className="btn btn--secondary" onClick={() => inputRef.current?.click()} disabled={busy}>
                {t('profile.chooseAnother')}
              </button>
              <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={busy}>
                {busy ? t('common.saving') : t('profile.savePhoto')}
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}

/* ---------- Contribution-style heatmap (CSS grid, one column per week) ---------- */

function level(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0
  return Math.max(1, Math.min(4, Math.ceil((count / max) * 4)))
}

function Heatmap({ days, weekStartsOn }: { days: ActivityDay[]; weekStartsOn: number }) {
  const l = useLocale()
  const { t, rich } = l
  const scrollRef = useRef<HTMLDivElement>(null)

  // Show the most recent weeks first on narrow screens.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [days])

  if (days.length === 0) return null
  const max = Math.max(...days.map((d) => d.count))
  const first = parseLocalISODate(days[0]!.date)
  // Empty cells so the first column starts on the user's first weekday.
  const apiWeekdayOfFirst = (first.getDay() + 6) % 7
  const leading = (apiWeekdayOfFirst - weekStartsOn + 7) % 7
  const active = days.filter((d) => d.count > 0).length
  const rowLabels = orderedWeekdays(weekStartsOn).map((d, i) => (i % 2 === 1 ? l.capitalize(l.weekday(d, 'short')) : ''))
  // Month names above the column holding each month's first day.
  const months = days.flatMap((d, i) => {
    const date = parseLocalISODate(d.date)
    if (date.getDate() !== 1) return []
    return [{ col: Math.floor((leading + i) / 7), label: l.capitalize(l.date(date, { month: 'short' })) }]
  })

  return (
    <div className="heatmap">
      <div className="heatmap__body">
        <div className="heatmap__rows" aria-hidden>
          {rowLabels.map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
        <div className="heatmap__scroll" ref={scrollRef}>
          <div className="heatmap__months" aria-hidden>
            {months.map((m) => (
              <span key={m.col} style={{ ['--col' as string]: m.col }}>
                {m.label}
              </span>
            ))}
          </div>
          <div className="heatmap__grid" role="img" aria-label={t('heatmap.label', { active, total: days.length })}>
            {Array.from({ length: leading }, (_, i) => (
              <span key={`pad-${i}`} className="heatmap__cell is-pad" />
            ))}
            {days.map((d) => {
              const label = l.date(parseLocalISODate(d.date), {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              })
              return (
                <span
                  key={d.date}
                  className={`heatmap__cell lvl-${level(d.count, max)}`}
                  title={t('heatmap.cell', { count: d.count, date: label })}
                />
              )
            })}
          </div>
        </div>
      </div>
      <div className="heatmap__legend">
        <span>{rich('heatmap.activeDays', { count: active })}</span>
        <span className="heatmap__scale" aria-hidden>
          {t('heatmap.less')}
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`heatmap__cell lvl-${l}`} />
          ))}
          {t('heatmap.more')}
        </span>
      </div>
    </div>
  )
}
