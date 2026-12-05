import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api, errorMessage, NetworkError, type ActivityDay, type Stats } from '../api'
import { useAuth, useMe } from '../auth'
import { Avatar } from '../components/Avatar'
import { FlameIcon, StarIcon, TrophyIcon } from '../components/icons'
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
    <div className="page">
      <header className="page__head">
        <div>
          <span className="eyebrow">Your profile</span>
          <h1>Me</h1>
        </div>
        <Link to="/settings" className="btn btn--soft">
          Settings
        </Link>
      </header>

      <section className="card profile-card">
        <AvatarEditor />
        <div className="profile-card__text">
          <h2 className="profile-card__name">{user.display_name}</h2>
          {user.username && <p className="muted">@{user.username}</p>}
          {user.bio && <p className="profile-card__bio">{user.bio}</p>}
          <p className="muted small">Member since {memberSince}</p>
        </div>
      </section>

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      {stats === null ? (
        failed ? <Unavailable onRetry={() => void load()} /> : <SkeletonList rows={3} />
      ) : (
        <>
          <section className="section">
            <div className="section__head">
              <h2>Stats</h2>
            </div>
            <div className="stat-grid">
              <StatTile icon={<StarIcon size={18} />} value={stats.total_points} label="Total points" tone="gold" />
              <StatTile
                icon={<TrophyIcon size={18} />}
                value={stats.best_streak_ever?.length ?? 0}
                label={stats.best_streak_ever ? `Best streak · ${stats.best_streak_ever.habit_name}` : 'Best streak'}
              />
              <StatTile icon={<FlameIcon size={18} />} value={stats.perfect_days} label="Perfect days" tone="accent" />
              <StatTile value={stats.total_completions} label="Habit check-ins" />
              <StatTile
                value={stats.habits_active}
                label={stats.habits_archived > 0 ? `Active habits · ${stats.habits_archived} archived` : 'Active habits'}
              />
              <StatTile value={stats.tasks_done} label="Tasks done" />
            </div>
          </section>

          <section className="section">
            <div className="section__head">
              <h2>Activity</h2>
              <span className="section__meta">Last 12 months</span>
            </div>
            <div className="card heatmap-card">
              <Heatmap days={stats.activity} weekStartsOn={user.week_starts_on} />
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function StatTile({
  value,
  label,
  icon,
  tone,
}: {
  value: number
  label: string
  icon?: ReactNode
  tone?: 'gold' | 'accent'
}) {
  return (
    <div className={`card stat-tile${tone ? ` stat-tile--${tone}` : ''}`}>
      <span className="stat-tile__value">
        {icon}
        {value.toLocaleString()}
      </span>
      <span className="stat-tile__label">{label}</span>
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
      <Avatar user={user} size={96} />
      <div className="avatar-editor__actions">
        <button type="button" className="btn btn--soft btn--sm" onClick={() => inputRef.current?.click()}>
          {user.avatar_url ? 'Change photo' : 'Add photo'}
        </button>
        {user.avatar_url && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => void remove()}>
            Remove
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void pick(e)} />

      <Sheet title="New profile photo" open={pending !== null} onClose={() => setPending(null)}>
        {pending && (
          <div className="form">
            <div className="avatar-preview">
              <Avatar user={user} size={160} src={pending.url} />
              <p className="muted small">Cropped to a square and resized to 256 px.</p>
            </div>
            {error && <ErrorNotice message={error} />}
            <div className="button-row">
              <button type="button" className="btn btn--soft" onClick={() => inputRef.current?.click()} disabled={busy}>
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

  return (
    <div className="heatmap">
      <div className="heatmap__body">
        <div className="heatmap__rows" aria-hidden>
          {rowLabels.map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
        <div className="heatmap__scroll" ref={scrollRef}>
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
                  title={`${d.count === 0 ? 'Nothing' : `${d.count} done`} · ${label}`}
                />
              )
            })}
          </div>
        </div>
      </div>
      <div className="heatmap__legend muted small">
        <span>{active} active days</span>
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
