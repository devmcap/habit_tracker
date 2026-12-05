import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, errorMessage, NetworkError, type Difficulty, type Habit } from '../api'
import { ArchiveIcon, EditIcon, FlameIcon, PlusIcon, TrophyIcon, UndoIcon } from '../components/icons'
import { useToast } from '../components/toast'
import {
  DifficultyBadge,
  DifficultyPicker,
  EmptyState,
  ErrorNotice,
  Sheet,
  SkeletonList,
  Unavailable,
  WeekdayChips,
  WeekdayPicker,
} from '../components/ui'
import { useMe } from '../auth'
import { describeWeekdays } from '../dates'
import { useReloadSignal } from '../reload'

type Editing = { mode: 'create' } | { mode: 'edit'; habit: Habit } | null

export default function HabitsPage() {
  const toast = useToast()
  const reloadSignal = useReloadSignal()
  const [habits, setHabits] = useState<Habit[] | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<Editing>(null)

  const load = useCallback(async () => {
    try {
      setHabits(await api.listHabits(showArchived))
      setFailed(false)
      setError(null)
    } catch (err) {
      setFailed(err instanceof NetworkError)
      setError(err instanceof NetworkError ? null : errorMessage(err))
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
        message: archived ? `Archived “${habit.name}”` : `Restored “${habit.name}”`,
        kind: 'success',
        action: archived
          ? {
              label: 'Undo',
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
          <span className="eyebrow">Build the routine</span>
          <h1>Habits</h1>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
          <PlusIcon size={18} /> New
        </button>
      </header>

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      {habits === null ? (
        failed ? <Unavailable onRetry={() => void load()} /> : <SkeletonList rows={4} />
      ) : active.length === 0 ? (
        <EmptyState
          title="No habits yet — create your first one"
          body="Pick something small you want to do regularly. Consistency beats intensity."
          action={
            <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
              <PlusIcon size={18} /> Create a habit
            </button>
          }
        />
      ) : (
        <ul className="card-list">
          {active.map((h) => (
            <HabitItem key={h.id} habit={h} onEdit={() => setEditing({ mode: 'edit', habit: h })} onArchive={() => void setArchived(h, true)} />
          ))}
        </ul>
      )}

      <label className="switch-row">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        <span className="switch" aria-hidden />
        Show archived habits
      </label>

      {showArchived && habits !== null && (
        archived.length === 0 ? (
          <p className="muted center">No archived habits.</p>
        ) : (
          <ul className="card-list card-list--archived">
            {archived.map((h) => (
              <HabitItem key={h.id} habit={h} onRestore={() => void setArchived(h, false)} />
            ))}
          </ul>
        )
      )}

      <Sheet
        title={editing?.mode === 'edit' ? 'Edit habit' : 'New habit'}
        open={editing !== null}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <HabitForm
            key={editing.mode === 'edit' ? editing.habit.id : 'new'}
            initial={editing.mode === 'edit' ? editing.habit : undefined}
            onSaved={async (saved, isNew) => {
              setEditing(null)
              toast({ message: isNew ? `“${saved.name}” created. Let’s go!` : 'Habit updated', kind: 'success' })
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
  onEdit,
  onArchive,
  onRestore,
}: {
  habit: Habit
  onEdit?: () => void
  onArchive?: () => void
  onRestore?: () => void
}) {
  return (
    <li className={`card habit-item${habit.archived ? ' is-archived' : ''}`}>
      <div className="habit-item__top">
        <h3 className="habit-item__name">{habit.name}</h3>
        <DifficultyBadge difficulty={habit.difficulty} points={habit.points} />
      </div>
      <div className="habit-item__schedule">
        <WeekdayChips days={habit.weekdays} />
        <span className="muted small">{describeWeekdays(habit.weekdays)}</span>
      </div>
      <div className="habit-item__bottom">
        <div className="habit-item__streaks">
          <span className={`streak-stat${habit.current_streak > 0 ? ' is-lit' : ''}`}>
            <FlameIcon size={18} />
            <strong>{habit.current_streak}</strong>
            <small>current</small>
          </span>
          <span className="streak-stat streak-stat--best">
            <TrophyIcon size={16} />
            <strong>{habit.best_streak}</strong>
            <small>best</small>
          </span>
        </div>
        <div className="habit-item__actions">
          {onEdit && (
            <button type="button" className="icon-btn" aria-label={`Edit ${habit.name}`} onClick={onEdit}>
              <EditIcon size={18} />
            </button>
          )}
          {onArchive && (
            <button type="button" className="icon-btn" aria-label={`Archive ${habit.name}`} onClick={onArchive}>
              <ArchiveIcon size={18} />
            </button>
          )}
          {onRestore && (
            <button type="button" className="btn btn--soft btn--sm" onClick={onRestore}>
              <UndoIcon size={16} /> Restore
            </button>
          )}
        </div>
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
  const [name, setName] = useState(initial?.name ?? '')
  const [weekdays, setWeekdays] = useState<number[]>(initial?.weekdays ?? [0, 1, 2, 3, 4, 5, 6])
  const [difficulty, setDifficulty] = useState<Difficulty>(initial?.difficulty ?? 'medium')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { week_starts_on: weekStartsOn } = useMe()

  const valid = name.trim().length > 0 && weekdays.length > 0

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || saving) return
    setSaving(true)
    setError(null)
    try {
      const payload = { name: name.trim(), weekdays, difficulty }
      const saved = initial ? await api.updateHabit(initial.id, payload) : await api.createHabit(payload)
      await onSaved(saved, !initial)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span className="field__label">Name</span>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Read 10 pages"
          maxLength={120}
          autoFocus
          required
        />
      </label>

      <div className="field">
        <span className="field__label">Repeat on</span>
        <WeekdayPicker value={weekdays} onChange={setWeekdays} weekStartsOn={weekStartsOn} />
        {weekdays.length === 0 && <span className="field__hint field__hint--error">Pick at least one day.</span>}
      </div>

      <div className="field">
        <span className="field__label">Difficulty</span>
        <DifficultyPicker value={difficulty} onChange={setDifficulty} />
      </div>

      {error && <ErrorNotice message={error} />}

      <button type="submit" className="btn btn--primary btn--block" disabled={!valid || saving}>
        {saving ? 'Saving…' : initial ? 'Save changes' : 'Create habit'}
      </button>
    </form>
  )
}
