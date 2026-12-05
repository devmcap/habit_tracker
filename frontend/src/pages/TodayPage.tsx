import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { api, ApiError, errorMessage, NetworkError, type Task, type Today, type TodayHabit } from '../api'
import { PlusIcon, TallyMark, UndoIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { CheckBox, EmptyState, ErrorNotice, SkeletonList, Tally, Unavailable } from '../components/ui'
import {
  addDays,
  apiWeekday,
  dueLabel,
  formatLongDate,
  parseLocalISODate,
  streakText,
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
          message: `“${habit.name}” marked done for yesterday, +${habit.points} points`,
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
        toast({ message: `Done, +${updated.points} points`, kind: 'success' })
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
  const left = totalItems - doneItems
  const perfect = data?.perfect_day ?? false

  return (
    <div className="page today">
      {celebrate && <PerfectDayBanner />}

      <header className="today__head">
        <h1 className="today__weekday">{weekday}</h1>
        <p className="today__date">{rest}</p>
      </header>

      <section className={`daycount${perfect ? ' is-perfect' : ''}`} aria-label="Today’s progress">
        <div className="daycount__tally">
          {data && totalItems > 0 ? (
            <Tally done={doneItems} total={totalItems} height={44} />
          ) : (
            <span className="daycount__none">{data ? 'Nothing scheduled' : ' '}</span>
          )}
        </div>
        <div className="daycount__text">
          <p className="daycount__main">
            {data ? (
              totalItems === 0 ? (
                'A free day'
              ) : (
                <>
                  <strong>{doneItems}</strong> of {totalItems} done
                </>
              )
            ) : (
              ' '
            )}
          </p>
          <p className="daycount__sub">
            {!data ? (
              ' '
            ) : perfect ? (
              <mark className="highlight">Perfect day, bonus earned</mark>
            ) : left > 0 ? (
              `${left} more for a perfect day`
            ) : (
              'Perfect day'
            )}
          </p>
        </div>
        <p className="daycount__points">
          <span className="daycount__points-value" key={data?.total_points}>
            {data ? data.total_points.toLocaleString() : '–'}
          </span>
          <span className="daycount__points-label">points</span>
        </p>
      </section>

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      <section className="block" aria-labelledby="today-habits">
        <div className="block__head">
          <h2 id="today-habits">Habits</h2>
          {habits.length > 0 && (
            <span className="block__meta">
              {habitsDone} of {habits.length}
            </span>
          )}
        </div>

        {loading && !data ? (
          <SkeletonList rows={3} />
        ) : !data ? (
          <Unavailable onRetry={() => void load()} />
        ) : habits.length === 0 ? (
          <EmptyState
            title="No habits scheduled today"
            body="Habits you plan for this weekday show up here."
            action={
              <Link className="btn btn--secondary" to="/habits">
                <PlusIcon size={18} /> Create a habit
              </Link>
            }
          />
        ) : (
          <ul className="rows">
            {habits.map((h) => {
              const createdOn = h.created_at.slice(0, 10)
              const canMarkYesterday =
                !h.done_yesterday && h.weekdays.includes(yesterdayWeekday) && createdOn <= yesterdayISO
              return (
                <li
                  key={h.id}
                  className={`row habit-row${h.done_today ? ' is-done' : ''}${justDone.has(h.id) ? ' just-done' : ''}`}
                >
                  <button
                    type="button"
                    className="row__toggle"
                    aria-pressed={h.done_today}
                    onClick={() => void toggleHabit(h)}
                    disabled={busy.has(`h${h.id}`)}
                  >
                    <CheckBox shape="round" />
                    <span className="row__text">
                      <span className="row__name">{h.name}</span>
                      <span className="row__meta">
                        <span className={h.current_streak > 0 ? 'streak is-on' : 'streak'}>
                          {streakText(h.current_streak)}
                        </span>
                      </span>
                    </span>
                    <span className="row__points">+{h.points}</span>
                    <span className="float-points" aria-hidden>
                      +{h.points}
                    </span>
                  </button>
                  {canMarkYesterday && (
                    <button
                      type="button"
                      className="text-btn row__yesterday"
                      onClick={() => void markYesterday(h)}
                      disabled={busy.has(`y${h.id}`)}
                    >
                      <UndoIcon size={16} /> Did it yesterday? Mark it done
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="block" aria-labelledby="today-tasks">
        <div className="block__head">
          <h2 id="today-tasks">Tasks</h2>
          {pendingTasks.length > 0 && <span className="block__meta">{pendingTasks.length} to do</span>}
        </div>

        <form className="quick-add" onSubmit={addTask} noValidate>
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="Add a task for today"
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
          <p className="quiet-note">No tasks for today. Add one above if something comes up.</p>
        ) : (
          <ul className="rows">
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
  const overdue = task.overdue && !task.done
  return (
    <li className={`row task-row${task.done ? ' is-done' : ''}${overdue ? ' is-overdue' : ''}`}>
      <button
        type="button"
        className="row__toggle"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? `Mark “${task.name}” as not done` : `Complete “${task.name}”`}
        onClick={onToggle}
        disabled={busy}
      >
        <CheckBox shape="square" />
        <span className="row__text">
          <span className="row__name">
            <span className="strike">{task.name}</span>
          </span>
          <span className="row__meta">
            <span className={overdue ? 'due is-overdue' : 'due'}>{dueLabel(task.due_date, overdue)}</span>
          </span>
        </span>
        <span className="row__points">+{task.points}</span>
      </button>
    </li>
  )
}

/** Shown for a moment when the last item of the day is checked off. */
function PerfectDayBanner() {
  return (
    <div className="perfect-banner" aria-hidden>
      <TallyMark size={22} />
      <span>
        <strong>Perfect day.</strong> Everything done, bonus points added.
      </span>
    </div>
  )
}
