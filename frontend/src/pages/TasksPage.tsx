import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, errorMessage, NetworkError, type Difficulty, type Task, type TaskStatus } from '../api'
import { CalendarIcon, CheckIcon, CloseIcon, EditIcon, PlusIcon, TrashIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { DifficultyBadge, DifficultyPicker, EmptyState, ErrorNotice, Sheet, SkeletonList, Unavailable } from '../components/ui'
import { addDays, describeDueDate, todayISO, toLocalISODate } from '../dates'
import { useReloadSignal } from '../reload'

type Editing = { mode: 'create' } | { mode: 'edit'; task: Task } | null

const FILTERS: { value: TaskStatus; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'done', label: 'Done' },
  { value: 'all', label: 'All' },
]

export default function TasksPage() {
  const toast = useToast()
  const reloadSignal = useReloadSignal()
  const [status, setStatus] = useState<TaskStatus>('pending')
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<Editing>(null)
  const [busy, setBusy] = useState<Set<number>>(new Set())

  const load = useCallback(async () => {
    try {
      setTasks(await api.listTasks(status))
      setFailed(false)
      setError(null)
    } catch (err) {
      setFailed(err instanceof NetworkError)
      setError(err instanceof NetworkError ? null : errorMessage(err))
    }
  }, [status])

  useEffect(() => {
    void load()
  }, [load, reloadSignal])

  const run = async (task: Task, fn: () => Promise<void>) => {
    if (busy.has(task.id)) return
    setBusy((s) => new Set(s).add(task.id))
    try {
      await fn()
    } catch (err) {
      if (!(err instanceof NetworkError)) toast({ message: errorMessage(err), kind: 'error' })
    } finally {
      setBusy((s) => {
        const next = new Set(s)
        next.delete(task.id)
        return next
      })
    }
  }

  const toggleDone = (task: Task) =>
    run(task, async () => {
      const updated = await api.updateTask(task.id, { done: !task.done })
      if (updated.done) {
        toast({
          message: `Done! +${updated.points} points`,
          kind: 'success',
          action: { label: 'Undo', onClick: () => void api.updateTask(task.id, { done: false }).then(load) },
        })
      }
      await load()
    })

  const remove = (task: Task) =>
    run(task, async () => {
      await api.deleteTask(task.id)
      toast({ message: `Deleted “${task.name}”`, kind: 'info' })
      await load()
    })

  return (
    <div className="page">
      <header className="page__head">
        <div>
          <span className="eyebrow">Get things done</span>
          <h1>Tasks</h1>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
          <PlusIcon size={18} /> New
        </button>
      </header>

      <div className="segmented segmented--filter" role="tablist" aria-label="Filter tasks">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="tab"
            aria-selected={status === f.value}
            className={`segmented__opt${status === f.value ? ' is-active' : ''}`}
            onClick={() => {
              if (f.value !== status) {
                setTasks(null)
                setStatus(f.value)
              }
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      {tasks === null ? (
        failed ? <Unavailable onRetry={() => void load()} /> : <SkeletonList rows={4} />
      ) : tasks.length === 0 ? (
        status === 'done' ? (
          <EmptyState art="🏁" title="Nothing completed yet" body="Finished tasks will collect here." />
        ) : (
          <EmptyState
            art="📝"
            title={status === 'pending' ? 'All clear — no pending tasks' : 'No tasks yet — create your first one'}
            action={
              <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
                <PlusIcon size={18} /> New task
              </button>
            }
          />
        )
      ) : (
        <ul className="card-list">
          {tasks.map((t) => (
            <TaskItem
              key={t.id}
              task={t}
              busy={busy.has(t.id)}
              onToggle={() => void toggleDone(t)}
              onEdit={() => setEditing({ mode: 'edit', task: t })}
              onDelete={() => void remove(t)}
            />
          ))}
        </ul>
      )}

      <Sheet title={editing?.mode === 'edit' ? 'Edit task' : 'New task'} open={editing !== null} onClose={() => setEditing(null)}>
        {editing && (
          <TaskForm
            key={editing.mode === 'edit' ? editing.task.id : 'new'}
            initial={editing.mode === 'edit' ? editing.task : undefined}
            onSaved={async (saved, isNew) => {
              setEditing(null)
              toast({ message: isNew ? `Added “${saved.name}”` : 'Task updated', kind: 'success' })
              await load()
            }}
          />
        )}
      </Sheet>
    </div>
  )
}

function TaskItem({
  task,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  task: Task
  busy: boolean
  onToggle: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const askDelete = () => {
    if (confirming) {
      onDelete()
      return
    }
    setConfirming(true)
    timer.current = window.setTimeout(() => setConfirming(false), 3000)
  }

  const overdue = task.overdue && !task.done

  return (
    <li className={`card task-item${task.done ? ' is-done' : ''}${overdue ? ' is-overdue' : ''}`}>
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
      <div className="task-item__body">
        <span className="task-row__name">{task.name}</span>
        <span className="task-row__meta">
          {task.due_date ? (
            <span className={`tag${overdue ? ' tag--overdue' : ''}`}>
              <CalendarIcon size={12} /> {overdue ? 'Overdue · ' : ''}
              {describeDueDate(task.due_date)}
            </span>
          ) : (
            <span className="tag tag--muted">No date</span>
          )}
          <DifficultyBadge difficulty={task.difficulty} points={task.points} />
        </span>
      </div>
      <div className="task-item__actions">
        <button type="button" className="icon-btn" aria-label={`Edit ${task.name}`} onClick={onEdit}>
          <EditIcon size={18} />
        </button>
        <button
          type="button"
          className={`icon-btn${confirming ? ' icon-btn--danger is-confirming' : ''}`}
          aria-label={confirming ? `Confirm delete ${task.name}` : `Delete ${task.name}`}
          onClick={askDelete}
          disabled={busy}
        >
          {confirming ? <span className="confirm-label">Delete?</span> : <TrashIcon size={18} />}
        </button>
      </div>
    </li>
  )
}

function TaskForm({
  initial,
  onSaved,
}: {
  initial?: Task
  onSaved: (task: Task, isNew: boolean) => void | Promise<void>
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [dueDate, setDueDate] = useState<string>(initial?.due_date ?? '')
  const [difficulty, setDifficulty] = useState<Difficulty>(initial?.difficulty ?? 'medium')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [{ today, tomorrow }] = useState(() => ({
    today: todayISO(),
    tomorrow: toLocalISODate(addDays(new Date(), 1)),
  }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || saving) return
    setSaving(true)
    setError(null)
    try {
      const payload = { name: name.trim(), due_date: dueDate || null, difficulty }
      const saved = initial ? await api.updateTask(initial.id, payload) : await api.createTask(payload)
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
          placeholder="e.g. Call the dentist"
          maxLength={200}
          autoFocus
          required
        />
      </label>

      <div className="field">
        <span className="field__label">
          Due date <span className="muted">(optional)</span>
        </span>
        <div className="date-row">
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} aria-label="Due date" />
          {dueDate && (
            <button type="button" className="icon-btn" aria-label="Clear due date" onClick={() => setDueDate('')}>
              <CloseIcon size={18} />
            </button>
          )}
        </div>
        <div className="weekday-picker__presets">
          <button type="button" className={`chip-btn${dueDate === today ? ' is-on' : ''}`} onClick={() => setDueDate(today)}>
            Today
          </button>
          <button
            type="button"
            className={`chip-btn${dueDate === tomorrow ? ' is-on' : ''}`}
            onClick={() => setDueDate(tomorrow)}
          >
            Tomorrow
          </button>
          <button type="button" className={`chip-btn${dueDate === '' ? ' is-on' : ''}`} onClick={() => setDueDate('')}>
            No date
          </button>
        </div>
      </div>

      <div className="field">
        <span className="field__label">Difficulty</span>
        <DifficultyPicker value={difficulty} onChange={setDifficulty} />
      </div>

      {error && <ErrorNotice message={error} />}

      <button type="submit" className="btn btn--primary btn--block" disabled={!name.trim() || saving}>
        {saving ? 'Saving…' : initial ? 'Save changes' : 'Add task'}
      </button>
    </form>
  )
}
