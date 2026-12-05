import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link } from 'react-router'
import { api, errorMessage, NetworkError, type ActivityDay, type Stats } from '../api'
import { useAuth, useMe } from '../auth'
import { Avatar } from '../components/Avatar'
import { CameraIcon, SettingsIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { ErrorNotice, Sheet, SkeletonList, Unavailable } from '../components/ui'
import { orderedWeekdays, parseLocalISODate, WEEKDAY_SHORT } from '../dates'
import { squareAvatar, type ProcessedImage } from '../image'
import { useReloadSignal } from '../reload'

export default function ProfilePage() {
  const user = useMe()
  const reloadSignal = useReloadSignal()
  const [stats, setStats] = useState<Stats | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setStats(await api.stats())
      setFailed(false)
      setError(null)
    } catch (err) {
      setFailed(err instanceof NetworkError)
      setError(err instanceof NetworkError ? null : errorMessage(err))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadSignal])

  const memberSince = new Date(user.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

  return (
    <div className="page profile">
      <header className="profile__head">
        <AvatarEditor />
        <div className="profile__id">
          <h1 className="profile__name">{user.display_name}</h1>
          {user.username && <p className="profile__handle">@{user.username}</p>}
          {user.bio && <p className="profile__bio">{user.bio}</p>}
          <p className="profile__since">Member since {memberSince}</p>
        </div>
        <Link to="/settings" className="btn btn--secondary profile__settings">
          <SettingsIcon size={18} /> Settings
        </Link>
      </header>

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      {stats === null ? (
        failed ? <Unavailable onRetry={() => void load()} /> : <SkeletonList rows={3} />
      ) : (
        <>
          <section className="block" aria-labelledby="profile-record">
            <div className="block__head">
              <h2 id="profile-record">Record</h2>
            </div>
            <div className="record">
              <p className="record__lead">
                <span className="record__lead-value">{stats.total_points.toLocaleString()}</span>
                <span className="record__lead-label">points earned so far</span>
              </p>
              <dl className="ledger">
                <LedgerRow
                  label="Best streak"
                  value={`${stats.best_streak_ever?.length ?? 0} days`}
                  note={stats.best_streak_ever?.habit_name}
                />
                <LedgerRow label="Perfect days" value={stats.perfect_days.toLocaleString()} />
                <LedgerRow label="Habit check-ins" value={stats.total_completions.toLocaleString()} />
                <LedgerRow
                  label="Active habits"
                  value={stats.habits_active.toLocaleString()}
                  note={stats.habits_archived > 0 ? `${stats.habits_archived} archived` : undefined}
                />
                <LedgerRow label="Tasks done" value={stats.tasks_done.toLocaleString()} />
              </dl>
            </div>
          </section>

          <section className="block" aria-labelledby="profile-activity">
            <div className="block__head">
              <h2 id="profile-activity">Activity</h2>
              <span className="block__meta">Last 12 months</span>
            </div>
            <Heatmap days={stats.activity} weekStartsOn={user.week_starts_on} />
          </section>
        </>
      )}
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
  const [pending, setPending] = useState<(ProcessedImage & { url: string }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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
      toast({ message: 'Profile photo updated', kind: 'success' })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    try {
      setUser(await api.removeAvatar())
      toast({ message: 'Profile photo removed', kind: 'success' })
    } catch (err) {
      if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  return (
    <div className="avatar-editor">
      <button
        type="button"
        className="avatar-editor__pick"
        onClick={() => inputRef.current?.click()}
        aria-label={user.avatar_url ? 'Change profile photo' : 'Add profile photo'}
      >
        <Avatar user={user} size={88} />
        <span className="avatar-editor__badge" aria-hidden>
          <CameraIcon size={16} />
        </span>
      </button>
      {user.avatar_url && (
        <button type="button" className="text-btn avatar-editor__remove" onClick={() => void remove()}>
          Remove photo
        </button>
      )}
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pick(e)} />

      <Sheet title="New profile photo" open={pending !== null} onClose={() => setPending(null)}>
        {pending && (
          <div className="form">
            <div className="avatar-preview">
              <Avatar user={user} size={160} src={pending.url} />
              <p className="hint">Cropped to a square and resized to 256 px.</p>
            </div>
            {error && <ErrorNotice message={error} />}
            <div className="button-row">
              <button type="button" className="btn btn--secondary" onClick={() => inputRef.current?.click()} disabled={busy}>
                Choose another
              </button>
              <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={busy}>
                {busy ? 'Saving…' : 'Save photo'}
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
  const rowLabels = orderedWeekdays(weekStartsOn).map((d, i) => (i % 2 === 1 ? WEEKDAY_SHORT[d] : ''))
  // Month names above the column holding each month's first day.
  const months = days.flatMap((d, i) => {
    const date = parseLocalISODate(d.date)
    if (date.getDate() !== 1) return []
    return [{ col: Math.floor((leading + i) / 7), label: date.toLocaleDateString(undefined, { month: 'short' }) }]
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
          <div className="heatmap__grid" role="img" aria-label={`Activity on ${active} of the last ${days.length} days`}>
            {Array.from({ length: leading }, (_, i) => (
              <span key={`pad-${i}`} className="heatmap__cell is-pad" />
            ))}
            {days.map((d) => {
              const label = parseLocalISODate(d.date).toLocaleDateString(undefined, {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
              })
              return (
                <span
                  key={d.date}
                  className={`heatmap__cell lvl-${level(d.count, max)}`}
                  title={`${d.count === 0 ? 'Nothing done' : `${d.count} done`} on ${label}`}
                />
              )
            })}
          </div>
        </div>
      </div>
      <div className="heatmap__legend">
        <span>
          <strong>{active}</strong> active days
        </span>
        <span className="heatmap__scale" aria-hidden>
          Less
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`heatmap__cell lvl-${l}`} />
          ))}
          More
        </span>
      </div>
    </div>
  )
}
