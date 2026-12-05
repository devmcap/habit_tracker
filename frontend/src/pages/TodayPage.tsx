import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api, ApiError, errorMessage, NetworkError, type Task, type Today, type TodayHabit } from '../api'
import { CheckIcon, PlusIcon, StarIcon, TrophyIcon, UndoIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { EmptyState, ErrorNotice, SkeletonList, Streak, Unavailable } from '../components/ui'
import {
  addDays,
  apiWeekday,
  describeDueDate,
  formatLongDate,
  parseLocalISODate,
  todayISO,
  toLocalISODate,
} from '../dates'
import { useReloadSignal } from '../reload'

export default function TodayPage() {
  const toast = useToast()
  const reloadSignal = useReloadSignal()

  const [date, setDate] = useState(todayISO)
  const [data, setData] = useState<Today | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [justDone, setJustDone] = useState<Set<number>>(new Set())
  const [celebrate, setCelebrate] = useState(false)
  // Tasks completed from this screen today, kept visible so they can be undone.
  const [completedHere, setCompletedHere] = useState<Task[]>([])
  const [newTask, setNewTask] = useState('')
  const [adding, setAdding] = useState(false)

  const wasPerfect = useRef<boolean | null>(null)

  const load = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      const current = todayISO()
      if (current !== date) {
        setDate(current)
        setCompletedHere([])
      }
      if (!opts.silent) setLoading(true)
      try {
        const today = await api.today(current)
        setData(today)
        setError(null)
        // Celebrate the moment a day becomes perfect (not on first load).
        if (wasPerfect.current === false && today.perfect_day) {
          setCelebrate(true)
          window.setTimeout(() => setCelebrate(false), 2600)
        }
        wasPerfect.current = today.perfect_day
      } catch (err) {
        setError(err instanceof NetworkError ? null : errorMessage(err))
      } finally {
        setLoading(false)
      }
    },
    [date],
  )

  useEffect(() => {
    void load()
  }, [reloadSignal, load])

  // Coming back to the app (e.g. next morning) refreshes the day.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load({ silent: true })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  const withBusy = async (key: string, fn: () => Promise<void>) => {
    if (busy.has(key)) return
    setBusy((s) => new Set(s).add(key))
    try {
      await fn()
    } finally {
      setBusy((s) => {
        const next = new Set(s)
        next.delete(key)
        return next
      })
    }
  }

  const patchHabit = (id: number, patch: Partial<TodayHabit>, pointsDelta = 0) =>
    setData((d) =>
      d
        ? {
            ...d,
            total_points: d.total_points + pointsDelta,
            habits: d.habits.map((h) => (h.id === id ? { ...h, ...patch } : h)),
          }
        : d,
    )

  const flashDone = (id: number) => {
    setJustDone((s) => new Set(s).add(id))
    window.setTimeout(
      () =>
        setJustDone((s) => {
          const next = new Set(s)
          next.delete(id)
          return next
        }),
      1100,
    )
  }

  const toggleHabit = (habit: TodayHabit) =>
    withBusy(`h${habit.id}`, async () => {
      const markDone = !habit.done_today
      patchHabit(habit.id, { done_today: markDone }, markDone ? habit.points : -habit.points)
      if (markDone) flashDone(habit.id)
      try {
        if (markDone) await api.completeHabit(habit.id, date)
        else await api.uncompleteHabit(habit.id, date)
      } catch (err) {
        // 409 = already completed on the server: our state is simply stale.
        if (!(err instanceof ApiError && err.status === 409)) {
          patchHabit(habit.id, { done_today: habit.done_today }, markDone ? -habit.points : habit.points)
          if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
          return
        }
      }
      await load({ silent: true })
    })

  const markYesterday = (habit: TodayHabit) =>
    withBusy(`y${habit.id}`, async () => {
      const yesterday = toLocalISODate(addDays(parseLocalISODate(date), -1))
      patchHabit(habit.id, { done_yesterday: true }, habit.points)
      try {
        await api.completeHabit(habit.id, yesterday)
        toast({
          message: `“${habit.name}” saved for yesterday · +${habit.points}`,
          kind: 'success',
          action: {
            label: 'Undo',
            onClick: () => {
              void api
                .uncompleteHabit(habit.id, yesterday)
                .then(() => load({ silent: true }))
                .catch((e: unknown) => toast({ message: errorMessage(e), kind: 'error' }))
            },
          },
        })
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 409)) {
          patchHabit(habit.id, { done_yesterday: false }, -habit.points)
          if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
          return
        }
      }
      await load({ silent: true })
    })

  const completeTask = (task: Task) =>
    withBusy(`t${task.id}`, async () => {
      try {
        const updated = await api.updateTask(task.id, { done: true })
        setCompletedHere((list) => [{ ...updated, done: true }, ...list.filter((t) => t.id !== task.id)])
        toast({ message: `Nice! +${updated.points} points`, kind: 'success' })
        await load({ silent: true })
      } catch (err) {
        if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
      }
    })

  const reopenTask = (task: Task) =>
    withBusy(`t${task.id}`, async () => {
      try {
        await api.updateTask(task.id, { done: false })
        setCompletedHere((list) => list.filter((t) => t.id !== task.id))
        await load({ silent: true })
      } catch (err) {
        if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
      }
    })

  const addTask = async (e: FormEvent) => {
    e.preventDefault()
    const name = newTask.trim()
    if (!name || adding) return
    setAdding(true)
    try {
      await api.createTask({ name, due_date: date, difficulty: 'medium' })
      setNewTask('')
      await load({ silent: true })
    } catch (err) {
      if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
    } finally {
      setAdding(false)
    }
  }

  const { weekday, rest } = formatLongDate(parseLocalISODate(date))

  const yesterdayWeekday = apiWeekday(addDays(parseLocalISODate(date), -1))
  const yesterdayISO = toLocalISODate(addDays(parseLocalISODate(date), -1))

  const pendingTasks = useMemo(() => {
    const doneIds = new Set(completedHere.map((t) => t.id))
    return (data?.tasks ?? []).filter((t) => !t.done && !doneIds.has(t.id))
  }, [data, completedHere])
  const doneTasks = useMemo(() => {
    const serverDone = (data?.tasks ?? []).filter((t) => t.done)
    const ids = new Set(serverDone.map((t) => t.id))
    return [...serverDone, ...completedHere.filter((t) => !ids.has(t.id))]
  }, [data, completedHere])

  const habits = data?.habits ?? []
  const habitsDone = habits.filter((h) => h.done_today).length
  const totalItems = habits.length + pendingTasks.length + doneTasks.length
  const doneItems = habitsDone + doneTasks.length
  const progress = totalItems === 0 ? 0 : doneItems / totalItems

  return (
    <div className="page today">
      {celebrate && <Celebration />}

      <header className="today__hero">
        <div className="today__date">
          <span className="eyebrow">{rest}</span>
          <h1>{weekday}</h1>
        </div>
        <ProgressRing value={progress} done={doneItems} total={totalItems} perfect={data?.perfect_day ?? false} />
      </header>

      <div className="stats">
        <div className="stat stat--points">
          <StarIcon size={18} />
          <span className="stat__value" key={data?.total_points}>
            {data ? data.total_points.toLocaleString() : '—'}
          </span>
          <span className="stat__label">points</span>
        </div>
        <div className={`stat stat--perfect${data?.perfect_day ? ' is-on' : ''}`}>
          <TrophyIcon size={18} />
          <span className="stat__label">
            {data?.perfect_day ? 'Perfect day!' : totalItems > 0 ? `${totalItems - doneItems} to perfect day` : 'Perfect day'}
          </span>
        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      <section className="section">
        <div className="section__head">
          <h2>Habits</h2>
          {habits.length > 0 && (
            <span className="section__meta">
              {habitsDone}/{habits.length} done
            </span>
          )}
        </div>

        {loading && !data ? (
          <SkeletonList rows={3} />
        ) : !data ? (
          <Unavailable onRetry={() => void load()} />
        ) : habits.length === 0 ? (
          <EmptyState
            title="No habits for today"
            body="Habits you schedule for this weekday show up here."
            action={
              <Link className="btn btn--soft" to="/habits">
                <PlusIcon size={18} /> Create a habit
              </Link>
            }
          />
        ) : (
          <ul className="habit-list">
            {habits.map((h) => {
              const createdOn = h.created_at.slice(0, 10)
              const canMarkYesterday =
                !h.done_yesterday && h.weekdays.includes(yesterdayWeekday) && createdOn <= yesterdayISO
              return (
                <li key={h.id} className={`habit-card${h.done_today ? ' is-done' : ''}${justDone.has(h.id) ? ' just-done' : ''}`}>
                  <button
                    type="button"
                    className="habit-card__main"
                    aria-pressed={h.done_today}
                    onClick={() => void toggleHabit(h)}
                    disabled={busy.has(`h${h.id}`)}
                  >
                    <span className="check" aria-hidden>
                      <CheckIcon size={18} />
                    </span>
                    <span className="habit-card__text">
                      <span className="habit-card__name">{h.name}</span>
                      <span className="habit-card__meta">
                        <Streak count={h.current_streak} />
                        <span className={`pts diff-${h.difficulty}`}>+{h.points}</span>
                      </span>
                    </span>
                    <span className="float-points" aria-hidden>
                      +{h.points}
                    </span>
                  </button>
                  {canMarkYesterday && (
                    <button
                      type="button"
                      className="habit-card__yesterday"
                      onClick={() => void markYesterday(h)}
                      disabled={busy.has(`y${h.id}`)}
                    >
                      <UndoIcon size={14} /> Forgot yesterday? Mark it done
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="section">
        <div className="section__head">
          <h2>Tasks</h2>
          {pendingTasks.length > 0 && <span className="section__meta">{pendingTasks.length} pending</span>}
        </div>

        <form className="quick-add" onSubmit={addTask}>
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="Add a task for today…"
            aria-label="New task for today"
            maxLength={200}
          />
          <button type="submit" className="quick-add__btn" disabled={!newTask.trim() || adding} aria-label="Add task">
            <PlusIcon size={20} />
          </button>
        </form>

        {loading && !data ? (
          <SkeletonList rows={2} />
        ) : !data ? null : pendingTasks.length === 0 && doneTasks.length === 0 ? (
          <EmptyState art="✨" title="Nothing pending" body="Enjoy the free time — or add a task above." />
        ) : (
          <ul className="task-list">
            {pendingTasks.map((t) => (
              <TaskRow key={t.id} task={t} busy={busy.has(`t${t.id}`)} onToggle={() => void completeTask(t)} />
            ))}
            {doneTasks.map((t) => (
              <TaskRow key={t.id} task={t} busy={busy.has(`t${t.id}`)} onToggle={() => void reopenTask(t)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function TaskRow({ task, busy, onToggle }: { task: Task; busy: boolean; onToggle: () => void }) {
  return (
    <li className={`task-row${task.done ? ' is-done' : ''}${task.overdue && !task.done ? ' is-overdue' : ''}`}>
      <button
        type="button"
        className="task-row__check"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? `Mark “${task.name}” as not done` : `Complete “${task.name}”`}
        onClick={onToggle}
        disabled={busy}
      >
        <span className="check check--sm" aria-hidden>
          <CheckIcon size={14} />
        </span>
      </button>
      <span className="task-row__text">
        <span className="task-row__name">{task.name}</span>
        <span className="task-row__meta">
          {task.overdue && !task.done ? (
            <span className="tag tag--overdue">Overdue · {task.due_date ? describeDueDate(task.due_date) : ''}</span>
          ) : task.due_date ? (
            <span className="tag">{describeDueDate(task.due_date)}</span>
          ) : (
            <span className="tag tag--muted">No date</span>
          )}
          <span className={`pts diff-${task.difficulty}`}>+{task.points}</span>
        </span>
      </span>
    </li>
  )
}

function ProgressRing({ value, done, total, perfect }: { value: number; done: number; total: number; perfect: boolean }) {
  const r = 28
  const c = 2 * Math.PI * r
  return (
    <div className={`ring${perfect ? ' is-perfect' : ''}`} aria-label={`${done} of ${total} done today`} role="img">
      <svg viewBox="0 0 72 72" width="72" height="72">
        <circle className="ring__track" cx="36" cy="36" r={r} />
        <circle
          className="ring__fill"
          cx="36"
          cy="36"
          r={r}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value)}
          transform="rotate(-90 36 36)"
        />
      </svg>
      <span className="ring__label">
        {perfect ? (
          <TrophyIcon size={22} />
        ) : (
          <>
            <strong>{done}</strong>
            <small>/{total}</small>
          </>
        )}
      </span>
    </div>
  )
}

function Celebration() {
  const pieces = Array.from({ length: 28 }, (_, i) => i)
  return (
    <div className="celebrate" aria-hidden>
      <div className="celebrate__card">
        <TrophyIcon size={36} />
        <strong>Perfect day!</strong>
        <span>Everything done. Bonus earned.</span>
      </div>
      {pieces.map((i) => (
        <span
          key={i}
          className="confetti"
          style={{
            left: `${(i * 37) % 100}%`,
            animationDelay: `${(i % 7) * 70}ms`,
            ['--hue' as string]: `${(i * 47) % 360}`,
            ['--drift' as string]: `${((i * 53) % 120) - 60}px`,
          }}
        />
      ))}
    </div>
  )
}
