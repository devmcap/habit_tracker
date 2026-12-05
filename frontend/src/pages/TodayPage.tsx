import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api, ApiError, NetworkError, type Task, type Today, type TodayHabit } from '../api'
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
  const [loading, setLoading] = useState(true)
  // Kept as the raw error so it is translated at render time (and re-translated on a language switch).
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [justDone, setJustDone] = useState<Set<number>>(new Set())
  const [celebrate, setCelebrate] = useState(false)
  // Tasks completed from this screen today, kept visible so they can be undone.
  const [completedHere, setCompletedHere] = useState<Task[]>([])
  const taskForm = useForm({
    initial: { name: '' },
    validate: ({ name }) => ({ name: name.trim() ? null : fieldErrors.taskNameRequired }),
  })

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
        setError(err instanceof NetworkError ? null : err)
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

  const addTask = taskForm.handleSubmit(async ({ name }) => {
    await api.createTask({ name: name.trim(), due_date: date, difficulty: 'medium' })
    taskForm.reset()
    await load({ silent: true })
  })

  const { weekday, rest } = formatLongDate(parseLocalISODate(date), l)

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

      <section className={`daycount${perfect ? ' is-perfect' : ''}`} aria-label={t('today.progress')}>
        <div className="daycount__tally">
          {data && totalItems > 0 ? (
            <Tally done={doneItems} total={totalItems} height={44} />
          ) : (
            <span className="daycount__none">{data ? t('today.nothingScheduled') : ' '}</span>
          )}
        </div>
        <div className="daycount__text">
          <p className="daycount__main">
            {data ? (
              totalItems === 0 ? (
                t('today.freeDay')
              ) : (
                rich('today.doneOfTotal', { done: doneItems, total: totalItems })
              )
            ) : (
              ' '
            )}
          </p>
          <p className="daycount__sub">
            {!data ? (
              ' '
            ) : perfect ? (
              <mark className="highlight">{t('today.perfectBonus')}</mark>
            ) : left > 0 ? (
              t('today.moreForPerfect', { count: left })
            ) : (
              t('today.perfect')
            )}
          </p>
        </div>
        <p className="daycount__points">
          <span className="daycount__points-value" key={data?.total_points}>
            {data ? l.number(data.total_points) : '–'}
          </span>
          <span className="daycount__points-label">{t('common.pointsWord', { count: data?.total_points ?? 0 })}</span>
        </p>
      </section>

      {error != null && <ErrorNotice message={errorMessage(error)} onRetry={() => void load()} />}

      <section className="block" aria-labelledby="today-habits">
        <div className="block__head">
          <h2 id="today-habits">{t('today.habits')}</h2>
          {habits.length > 0 && (
            <span className="block__meta">{t('today.habitsCount', { done: habitsDone, total: habits.length })}</span>
          )}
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
                          {streakText(h.current_streak, l)}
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
                      <UndoIcon size={16} /> {t('today.markYesterday')}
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
          <h2 id="today-tasks">{t('today.tasks')}</h2>
          {pendingTasks.length > 0 && <span className="block__meta">{t('today.toDo', { count: pendingTasks.length })}</span>}
        </div>

        <form noValidate onSubmit={(e) => void addTask(e)} onPointerDownCapture={taskForm.holdBlur}>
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

/** Shown for a moment when the last item of the day is checked off. */
function PerfectDayBanner() {
  const { rich } = useLocale()
  return (
    <div className="perfect-banner" aria-hidden>
      <TallyMark size={22} />
      <span>{rich('today.perfectBanner')}</span>
    </div>
  )
}
