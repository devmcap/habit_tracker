import { useCallback, useEffect, useState } from 'react'
import { api, NetworkError, type Difficulty, type Habit } from '../api'
import { ArchiveIcon, EditIcon, PlusIcon, UndoIcon } from '../components/icons'
import { useToast } from '../components/toast'
import {
  DifficultyLabel,
  DifficultyPicker,
  EmptyState,
  ErrorNotice,
  Sheet,
  SkeletonList,
  Unavailable,
  WeekSchedule,
  WeekdayPicker,
} from '../components/ui'
import { describeWeekdays } from '../dates'
import { useDocumentTitle, useLocale } from '../i18n/LocaleProvider'
import { useReloadSignal } from '../reload'
import { Field, RequiredLegend } from '../forms/Field'
import { fieldErrors } from '../forms/messages'
import { isBlank } from '../forms/rules'
import { useForm } from '../forms/useForm'

type Editing = { mode: 'create' } | { mode: 'edit'; habit: Habit } | null

export default function HabitsPage() {
  const toast = useToast()
  const reloadSignal = useReloadSignal()
  const [habits, setHabits] = useState<Habit[] | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<Editing>(null)
  const { t, errorMessage, weekStartsOn } = useLocale()
  useDocumentTitle('habits.title')

  const load = useCallback(async () => {
    try {
      setHabits(await api.listHabits(showArchived))
      setFailed(false)
      setError(null)
    } catch (err) {
      setFailed(err instanceof NetworkError)
      setError(err instanceof NetworkError ? null : err)
    }
  }, [showArchived])

  useEffect(() => {
    void load()
  }, [load, reloadSignal])

  const setArchived = async (habit: Habit, archived: boolean) => {
    try {
      if (archived) await api.archiveHabit(habit.id)
      else await api.updateHabit(habit.id, { archived: false })
      toast({
        message: t(archived ? 'habits.archived' : 'habits.restored', { name: habit.name }),
        kind: 'success',
        action: archived
          ? {
              label: t('common.undo'),
              onClick: () => void api.updateHabit(habit.id, { archived: false }).then(load),
            }
          : undefined,
      })
      await load()
    } catch (err) {
      if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
    }
  }

  const active = habits?.filter((h) => !h.archived) ?? []
  const archived = habits?.filter((h) => h.archived) ?? []

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <h1>{t('habits.title')}</h1>
          <p className="page__lede">
            {habits === null || active.length === 0
              ? t('habits.ledeEmpty')
              : t('habits.ledeSummary', {
                  active: active.length,
                  streak: Math.max(...active.map((h) => h.current_streak)),
                })}
          </p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
          <PlusIcon size={18} /> {t('habits.new')}
        </button>
      </header>

      {error != null && <ErrorNotice message={errorMessage(error)} onRetry={() => void load()} />}

      {habits === null ? (
        failed ? <Unavailable onRetry={() => void load()} /> : <SkeletonList rows={4} />
      ) : active.length === 0 ? (
        <EmptyState
          title={t('habits.emptyTitle')}
          body={t('habits.emptyBody')}
          action={
            <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
              <PlusIcon size={18} /> {t('habits.createCta')}
            </button>
          }
        />
      ) : (
        <ul className="rows rows--habits">
          {active.map((h) => (
            <HabitItem
              key={h.id}
              habit={h}
              weekStartsOn={weekStartsOn}
              onEdit={() => setEditing({ mode: 'edit', habit: h })}
              onArchive={() => void setArchived(h, true)}
            />
          ))}
        </ul>
      )}

      <label className="switch-row">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        <span className="switch" aria-hidden />
        {t('habits.showArchived')}
      </label>

      {showArchived && habits !== null && (
        archived.length === 0 ? (
          <p className="quiet-note">{t('habits.noArchived')}</p>
        ) : (
          <ul className="rows rows--habits rows--archived">
            {archived.map((h) => (
              <HabitItem key={h.id} habit={h} weekStartsOn={weekStartsOn} onRestore={() => void setArchived(h, false)} />
            ))}
          </ul>
        )
      )}

      <Sheet
        title={t(editing?.mode === 'edit' ? 'habits.edit' : 'habits.new')}
        open={editing !== null}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <HabitForm
            key={editing.mode === 'edit' ? editing.habit.id : 'new'}
            initial={editing.mode === 'edit' ? editing.habit : undefined}
            onSaved={async (saved, isNew) => {
              setEditing(null)
              toast({ message: isNew ? t('habits.created', { name: saved.name }) : t('habits.saved'), kind: 'success' })
              await load()
            }}
          />
        )}
      </Sheet>
    </div>
  )
}

function HabitItem({
  habit,
  weekStartsOn,
  onEdit,
  onArchive,
  onRestore,
}: {
  habit: Habit
  weekStartsOn: number
  onEdit?: () => void
  onArchive?: () => void
  onRestore?: () => void
}) {
  const l = useLocale()
  const { t } = l
  return (
    <li className={`habit-item${habit.archived ? ' is-archived' : ''}`}>
      <div className="habit-item__main">
        <h3 className="habit-item__name">{habit.name}</h3>
        <p className="habit-item__schedule">
          <WeekSchedule days={habit.weekdays} weekStartsOn={weekStartsOn} />
          <span className="habit-item__days">{describeWeekdays(habit.weekdays, l)}</span>
        </p>
        <p className="habit-item__difficulty">
          <DifficultyLabel difficulty={habit.difficulty} points={habit.points} />
        </p>
      </div>
      <div className="habit-item__streak" aria-label={t('habits.streakLabel', { current: habit.current_streak, best: habit.best_streak })}>
        <span className={`habit-item__count${habit.current_streak > 0 ? ' is-on' : ''}`} aria-hidden>
          {habit.current_streak}
        </span>
        <span className="habit-item__unit" aria-hidden>
          {t('habits.dayUnit', { count: habit.current_streak })}
        </span>
        <span className="habit-item__best" aria-hidden>
          {t('habits.best', { count: habit.best_streak })}
        </span>
      </div>
      <div className="habit-item__actions">
        {onEdit && (
          <button type="button" className="icon-btn" aria-label={t('habits.editLabel', { name: habit.name })} onClick={onEdit}>
            <EditIcon size={20} />
          </button>
        )}
        {onArchive && (
          <button type="button" className="icon-btn" aria-label={t('habits.archiveLabel', { name: habit.name })} onClick={onArchive}>
            <ArchiveIcon size={20} />
          </button>
        )}
        {onRestore && (
          <button type="button" className="btn btn--secondary btn--sm" onClick={onRestore}>
            <UndoIcon size={16} /> {t('habits.restore')}
          </button>
        )}
      </div>
    </li>
  )
}

function HabitForm({
  initial,
  onSaved,
}: {
  initial?: Habit
  onSaved: (habit: Habit, isNew: boolean) => void | Promise<void>
}) {
  const { t, weekStartsOn } = useLocale()
  const form = useForm({
    initial: {
      name: initial?.name ?? '',
      weekdays: initial?.weekdays ?? [0, 1, 2, 3, 4, 5, 6],
      difficulty: initial?.difficulty ?? ('medium' as Difficulty),
    },
    validate: (v) => ({
      name: isBlank(v.name) ? fieldErrors.habitNameRequired : null,
      weekdays: v.weekdays.length === 0 ? fieldErrors.weekdaysRequired : null,
    }),
  })

  const submit = form.handleSubmit(async (v) => {
    const payload = { name: v.name.trim(), weekdays: v.weekdays, difficulty: v.difficulty }
    const saved = initial ? await api.updateHabit(initial.id, payload) : await api.createHabit(payload)
    await onSaved(saved, !initial)
  })

  return (
    <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
      <RequiredLegend />
      <Field id={form.id('name')} label={t('common.name')} required error={form.errors.name}>
        <input type="text" {...form.input('name')} placeholder={t('habits.namePlaceholder')} maxLength={100} autoFocus required />
      </Field>

      <Field id={form.id('weekdays')} label={t('habits.repeatOn')} required group error={form.errors.weekdays}>
        <WeekdayPicker
          value={form.values.weekdays}
          onChange={(days) => form.setValue('weekdays', days)}
          weekStartsOn={weekStartsOn}
        />
      </Field>

      <div className="field">
        <span className="field__label">{t('difficulty.label')}</span>
        <DifficultyPicker value={form.values.difficulty} onChange={(d) => form.setValue('difficulty', d)} />
      </div>

      {form.formError && <ErrorNotice message={form.formError} />}

      <button type="submit" className="btn btn--primary btn--block" disabled={form.submitting}>
        {form.submitting ? t('common.saving') : initial ? t('common.saveChanges') : t('habits.create')}
      </button>
    </form>
  )
}
