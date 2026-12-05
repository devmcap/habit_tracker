import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorMessage, NetworkError, type Difficulty, type Task, type TaskStatus } from '../api'
import { CloseIcon, EditIcon, PlusIcon, TrashIcon } from '../components/icons'
import { useToast } from '../components/toast'
import { CheckBox, DifficultyLabel, DifficultyPicker, EmptyState, ErrorNotice, Sheet, SkeletonList, Unavailable } from '../components/ui'
import { addDays, dueLabel, todayISO, toLocalISODate } from '../dates'
import { useReloadSignal } from '../reload'
import { Field, RequiredLegend } from '../forms/Field'
import { fieldErrors } from '../forms/messages'
import { isBlank } from '../forms/rules'
import { useForm } from '../forms/useForm'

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
          message: `Done, +${updated.points} points`,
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
          <h1>Tasks</h1>
          <p className="page__lede">One-off things to get done, with or without a date.</p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
          <PlusIcon size={18} /> New task
        </button>
      </header>

      <div className="tabs" role="tablist" aria-label="Filter tasks">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            role="tab"
            aria-selected={status === f.value}
            className={`tabs__tab${status === f.value ? ' is-active' : ''}`}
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
          <EmptyState title="Nothing completed yet" body="Tasks you finish are listed here." />
        ) : (
          <EmptyState
            title={status === 'pending' ? 'Nothing left to do' : 'No tasks yet'}
            body={status === 'pending' ? 'Add a task when something comes up.' : 'Add the first thing you need to get done.'}
            action={
              <button type="button" className="btn btn--primary" onClick={() => setEditing({ mode: 'create' })}>
                <PlusIcon size={18} /> New task
              </button>
            }
          />
        )
      ) : (
        <ul className="rows">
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
              toast({ message: isNew ? `Added “${saved.name}”` : 'Task saved', kind: 'success' })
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
    <li className={`row task-row task-item${task.done ? ' is-done' : ''}${overdue ? ' is-overdue' : ''}`}>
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
            <DifficultyLabel difficulty={task.difficulty} points={task.points} />
          </span>
        </span>
      </button>
      <div className="row__actions">
        <button type="button" className="icon-btn" aria-label={`Edit ${task.name}`} onClick={onEdit}>
          <EditIcon size={20} />
        </button>
        <button
          type="button"
          className={`icon-btn${confirming ? ' icon-btn--confirm' : ''}`}
          aria-label={confirming ? `Confirm delete ${task.name}` : `Delete ${task.name}`}
          onClick={askDelete}
          disabled={busy}
        >
          {confirming ? <span className="confirm-label">Delete?</span> : <TrashIcon size={20} />}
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
  const form = useForm({
    initial: {
      name: initial?.name ?? '',
      due_date: initial?.due_date ?? '',
      difficulty: initial?.difficulty ?? ('medium' as Difficulty),
    },
    validate: (v) => ({
      name: isBlank(v.name) ? fieldErrors.taskNameRequired : null,
    }),
  })
  const dueDate = form.values.due_date
  const setDueDate = (d: string) => form.setValue('due_date', d)

  const [{ today, tomorrow }] = useState(() => ({
    today: todayISO(),
    tomorrow: toLocalISODate(addDays(new Date(), 1)),
  }))

  const submit = form.handleSubmit(async (v) => {
    const payload = { name: v.name.trim(), due_date: v.due_date || null, difficulty: v.difficulty }
    const saved = initial ? await api.updateTask(initial.id, payload) : await api.createTask(payload)
    await onSaved(saved, !initial)
  })

  return (
    <form className="form" onSubmit={(e) => void submit(e)} onPointerDownCapture={form.holdBlur} noValidate>
      <RequiredLegend />
      <Field id={form.id('name')} label="Name" required error={form.errors.name}>
        <input type="text" {...form.input('name')} placeholder="e.g. Call the dentist" maxLength={200} autoFocus required />
      </Field>

      <Field id={form.id('due_date')} label="Due date" optional error={form.errors.due_date}>
        {(aria) => (
          <>
            <div className="date-row">
              <input type="date" {...form.input('due_date')} {...aria} />
              {dueDate && (
                <button type="button" className="icon-btn" aria-label="Clear due date" onClick={() => setDueDate('')}>
                  <CloseIcon size={18} />
                </button>
              )}
            </div>
            <div className="presets">
              <button type="button" className={`preset${dueDate === today ? ' is-on' : ''}`} onClick={() => setDueDate(today)}>
                Today
              </button>
              <button
                type="button"
                className={`preset${dueDate === tomorrow ? ' is-on' : ''}`}
                onClick={() => setDueDate(tomorrow)}
              >
                Tomorrow
              </button>
              <button type="button" className={`preset${dueDate === '' ? ' is-on' : ''}`} onClick={() => setDueDate('')}>
                No date
              </button>
            </div>
          </>
        )}
      </Field>

      <div className="field">
        <span className="field__label">Difficulty</span>
        <DifficultyPicker value={form.values.difficulty} onChange={(d) => form.setValue('difficulty', d)} />
      </div>

      {form.formError && <ErrorNotice message={form.formError} />}

      <button type="submit" className="btn btn--primary btn--block" disabled={form.submitting}>
        {form.submitting ? 'Saving…' : initial ? 'Save changes' : 'Add task'}
      </button>
    </form>
  )
}
