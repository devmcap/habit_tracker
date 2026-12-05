import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { api, ApiError, NetworkError, type ActivityDay, type Task, type Today, type TodayHabit } from '../api'
import { PlusIcon, TallyMark, UndoIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { CheckBox, EmptyState, ErrorNotice, SkeletonList, Unavailable } from '../components/ui'
import {
  addDays,
  apiWeekday,
  dueLabel,
  parseLocalISODate,
  streakText,
  todayISO,
  toLocalISODate,
} from '../dates'
import { useDocumentTitle, useLocale } from '../i18n/LocaleProvider'
import { Field } from '../forms/Field'
import { fieldErrors } from '../forms/messages'
import { useForm } from '../forms/useForm'
import { useReloadSignal } from '../reload'

export default function TodayPage() {
  const toast = useToast()
  const reloadSignal = useReloadSignal()
  const l = useLocale()
  const { t, rich, errorMessage } = l
  useDocumentTitle('nav.today')

  const [date, setDate] = useState(todayISO)
  const [data, setData] = useState<Today | null>(null)
  const [activity, setActivity] = useState<ActivityDay[]>([])
  const [loading, setLoading] = useState(true)
  // Kept as the raw error so it is translated at render time (and re-translated on a language switch).
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [justDone, setJustDone] = useState<Set<number>>(new Set())
  const [celebration, setCelebration] = useState<number | null>(null)
  // Tasks completed from this screen today, kept visible so they can be undone.
  const [completedHere, setCompletedHere] = useState<Task[]>([])
  const taskForm = useForm({
    initial: { name: '' },
    validate: ({ name }) => ({ name: name.trim() ? null : fieldErrors.taskNameRequired }),
  })

  const shownDate = useRef(date)
  const confirmedToday = useRef<Today | null>(null)
  const latestLoad = useRef(0)
  const pendingHabitChanges = useRef(new Map<string, number>())
  const nextCelebration = useRef(0)

  const load = useCallback(async (opts: { silent?: boolean } = {}) => {
    const request = ++latestLoad.current
    const current = todayISO()
    if (current !== shownDate.current) {
      shownDate.current = current
      confirmedToday.current = null
      setDate(current)
      setData(null)
      setActivity([])
      setCompletedHere([])
      setJustDone(new Set())
      setCelebration(null)
      setLoading(true)
    }
    if (!opts.silent) setLoading(true)
    try {
      const today = await api.today(current)
      if (request !== latestLoad.current || current !== todayISO()) return
      // The final pending write refreshes again, so this snapshot cannot overwrite optimistic changes.
      if (pendingHabitChanges.current.has(current)) return
      confirmedToday.current = today
      setData(today)
      setError(null)
      // The checklist can render while recent activity loads.
      void api.stats().then(
        ({ activity }) => {
          if (request === latestLoad.current && current === todayISO()) {
            setActivity(activity.filter((day) => day.date <= current).slice(-7))
          }
        },
        () => {
          if (request === latestLoad.current) setActivity([])
        },
      )
    } catch (err) {
      if (request === latestLoad.current && current === todayISO()) {
        setError(err instanceof NetworkError ? null : err)
      }
    } finally {
      if (request === latestLoad.current) setLoading(false)
    }
  }, [])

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

  useEffect(() => {
    if (celebration === null) return
    const timer = window.setTimeout(() => setCelebration(null), 3000)
    return () => window.clearTimeout(timer)
  }, [celebration])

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
      d?.date === date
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
      if (date !== todayISO()) {
        await load()
        return
      }
      const markDone = !habit.done_today
      const pending = pendingHabitChanges.current
      pending.set(date, (pending.get(date) ?? 0) + 1)
      patchHabit(habit.id, { done_today: markDone }, markDone ? habit.points : -habit.points)
      if (markDone) flashDone(habit.id)
      let saved = false
      let alreadyDone = false
      try {
        if (markDone) await api.completeHabit(habit.id, date)
        else await api.uncompleteHabit(habit.id, date)
        saved = true
      } catch (err) {
        alreadyDone = markDone && err instanceof ApiError && err.status === 409
        if (!alreadyDone) {
          patchHabit(habit.id, { done_today: habit.done_today }, markDone ? -habit.points : habit.points)
          if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
        }
      } finally {
        const remaining = (pending.get(date) ?? 1) - 1
        if (remaining === 0) pending.delete(date)
        else pending.set(date, remaining)
      }

      const confirmed = confirmedToday.current
      if ((saved || alreadyDone) && confirmed?.date === date && date === todayISO()) {
        const wasIncomplete = confirmed.habits.some((h) => !h.done_today)
        const habits = confirmed.habits.map((h) => (h.id === habit.id ? { ...h, done_today: markDone } : h))
        confirmedToday.current = { ...confirmed, habits }
        if (saved && markDone && wasIncomplete && habits.every((h) => h.done_today)) {
          setCelebration(++nextCelebration.current)
        } else if (saved && !markDone) {
          setCelebration(null)
        }
      }
      if (!pending.has(date)) await load({ silent: true })
    })

  const markYesterday = (habit: TodayHabit) =>
    withBusy(`y${habit.id}`, async () => {
      const yesterday = toLocalISODate(addDays(parseLocalISODate(date), -1))
      patchHabit(habit.id, { done_yesterday: true }, habit.points)
      try {
        await api.completeHabit(habit.id, yesterday)
        toast({
          message: t('today.markedYesterday', { name: habit.name, points: habit.points }),
          kind: 'success',
          action: {
            label: t('common.undo'),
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
        toast({ message: t('common.donePoints', { points: updated.points }), kind: 'success' })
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

  const addTask = async ({ name }: { name: string }) => {
    await api.createTask({ name: name.trim(), due_date: date, difficulty: 'medium' })
    taskForm.reset()
    await load({ silent: true })
  }

  const dateLabel = l.date(parseLocalISODate(date), { dateStyle: 'full' })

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
      <div role="status" aria-atomic="true">
        {celebration !== null && <HabitCelebration key={celebration} />}
      </div>

      <div className="today__hero">
        <header className="today__head">
          <h1>{t('nav.today')}</h1>
          <time className="today__date" dateTime={date}>{l.capitalize(dateLabel)}</time>
        </header>

        <section className="daycount" aria-label={t('today.progress')} aria-busy={loading}>
          {data && (
            <>
              {habits.length > 0 && (
                <p className="daycount__habits">
                  <span className="daycount__count">
                    {t('today.habitsCount', { done: habitsDone, total: habits.length })}
                  </span>{' '}
                  {t('today.habits')}
                </p>
              )}
              {(habits.length === 0 || totalItems > habits.length) && (
                <p className="daycount__main">
                  {totalItems === 0 ? t('today.freeDay') : rich('today.doneOfTotal', { done: doneItems, total: totalItems })}
                </p>
              )}
              {totalItems > 0 && (
                <p className="daycount__sub">
                  {perfect ? (
                    <mark className="highlight">{t('today.perfectBonus')}</mark>
                  ) : left > 0 ? (
                    t('today.moreForPerfect', { count: left })
                  ) : (
                    t('today.perfect')
                  )}
                </p>
              )}
              <p className="daycount__points">
                <strong>{l.number(data.total_points)}</strong>{' '}
                {t('common.pointsWord', { count: data.total_points })}
              </p>
            </>
          )}
        </section>
      </div>

      {error != null && <ErrorNotice message={errorMessage(error)} onRetry={() => void load()} />}

      <section className="block" aria-labelledby="today-habits">
        <div className="block__head">
          <h2 id="today-habits">{t('today.habits')}</h2>
        </div>

        {loading && !data ? (
          <SkeletonList rows={3} />
        ) : !data ? (
          <Unavailable onRetry={() => void load()} />
        ) : habits.length === 0 ? (
          <EmptyState
            title={t('today.noHabitsTitle')}
            body={t('today.noHabitsBody')}
            action={
              <Link className="btn btn--secondary" to="/habits">
                <PlusIcon size={18} /> {t('today.createHabit')}
              </Link>
            }
          />
        ) : (
          <ul className="rows today__habits" role="list">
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
                    <span className="habit-sprig" aria-hidden="true" />
                    <span className="row__text">
                      <span className="row__name">{h.name}</span>
                      <span className="row__meta">
                        <span className={h.current_streak > 0 ? 'streak is-on' : 'streak'}>
                          {streakText(h.current_streak, l)}
                        </span>
                      </span>
                    </span>
                    <span className="row__points">+{h.points}</span>
                    <CheckBox shape="round" />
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
                      <UndoIcon size={16} /> {t('today.markYesterday')}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {activity.length > 0 && <RecentActivity days={activity} date={date} />}

      <section className="block" aria-labelledby="today-tasks">
        <div className="block__head">
          <h2 id="today-tasks">{t('today.tasks')}</h2>
          {pendingTasks.length > 0 && <span className="block__meta">{t('today.toDo', { count: pendingTasks.length })}</span>}
        </div>

        <form noValidate onSubmit={(e) => void taskForm.handleSubmit(addTask)(e)} onPointerDownCapture={taskForm.holdBlur}>
          <Field id={taskForm.id('name')} label={t('today.addLabel')} required error={taskForm.errors.name}>
            {(aria) => (
              <div className="quick-add">
                <input
                  type="text"
                  {...taskForm.input('name')}
                  {...aria}
                  placeholder={t('today.addPlaceholder')}
                  maxLength={200}
                  required
                />
                <button type="submit" className="quick-add__btn" disabled={taskForm.submitting} aria-label={t('today.addButton')}>
                  <PlusIcon size={20} />
                </button>
              </div>
            )}
          </Field>
          {taskForm.formError && <ErrorNotice message={taskForm.formError} />}
        </form>

        {loading && !data ? (
          <SkeletonList rows={2} />
        ) : !data ? null : pendingTasks.length === 0 && doneTasks.length === 0 ? (
          <p className="quiet-note">{t('today.noTasks')}</p>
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

function RecentActivity({ days, date }: { days: ActivityDay[]; date: string }) {
  const l = useLocale()
  const max = Math.max(1, ...days.map((day) => day.count))
  return (
    <section className="block" aria-labelledby="today-activity">
      <div className="block__head">
        <h2 id="today-activity">{l.t('profile.activity')}</h2>
      </div>
      <ul className="today-activity" role="list">
        {days.map((day) => {
          const value = parseLocalISODate(day.date)
          const label = l.t('heatmap.cell', { count: day.count, date: l.date(value, { dateStyle: 'long' }) })
          const level = Math.ceil((day.count / max) * 4)
          return (
            <li key={day.date} className={`today-activity__day lvl-${level}`} title={label}>
              <time dateTime={day.date} aria-current={day.date === date ? 'date' : undefined}>
                <span aria-hidden="true">{l.date(value, { day: 'numeric' })}</span>
                <span className="visually-hidden">{label}</span>
              </time>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function TaskRow({ task, busy, onToggle }: { task: Task; busy: boolean; onToggle: () => void }) {
  const l = useLocale()
  const overdue = task.overdue && !task.done
  return (
    <li className={`row task-row${task.done ? ' is-done' : ''}${overdue ? ' is-overdue' : ''}`}>
      <button
        type="button"
        className="row__toggle"
        role="checkbox"
        aria-checked={task.done}
        aria-label={l.t(task.done ? 'task.markNotDone' : 'task.complete', { name: task.name })}
        onClick={onToggle}
        disabled={busy}
      >
        <CheckBox shape="square" />
        <span className="row__text">
          <span className="row__name">
            <span className="strike">{task.name}</span>
          </span>
          <span className="row__meta">
            <span className={overdue ? 'due is-overdue' : 'due'}>{dueLabel(task.due_date, overdue, l)}</span>
          </span>
        </span>
        <span className="row__points">+{task.points}</span>
      </button>
    </li>
  )
}

const confetti = Array.from({ length: 28 }, (_, index) => {
  const angle = (index / 28) * 2 * Math.PI
  const distance = 72 + (index % 5) * 24
  return {
    '--x': Math.round(Math.cos(angle) * distance),
    '--y': Math.round(Math.sin(angle) * distance),
    '--spin': `${(index % 2 ? -1 : 1) * (180 + index * 21)}deg`,
    '--delay': `${(index % 4) * 35}ms`,
    '--color': ['var(--pen)', 'var(--heat-3)', 'var(--highlight)', 'var(--ink)'][index % 4],
  } as CSSProperties
})

function HabitCelebration() {
  const { t } = useLocale()
  return (
    <div className="habit-celebration">
      <span className="habit-celebration__confetti" aria-hidden="true">
        {confetti.map((style, index) => <i key={index} style={style} />)}
      </span>
      <span className="habit-celebration__banner">
        <TallyMark size={22} aria-hidden="true" />
        {t('today.allHabitsComplete')}
      </span>
    </div>
  )
}
