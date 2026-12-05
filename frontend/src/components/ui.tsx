import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { Difficulty } from '../api'
import { DIFFICULTIES, DIFFICULTY_POINTS, orderedWeekdays, WEEKDAY_LETTER, WEEKDAY_SHORT } from '../dates'
import { AlertIcon, CloseIcon, FlameIcon } from './icons'

/* ---------- Bottom sheet / dialog ---------- */

export function Sheet({
  title,
  open,
  onClose,
  children,
}: {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      // Focus the first field rather than the close button.
      dialog.querySelector<HTMLElement>('input, textarea, select')?.focus()
    }
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // Click on the backdrop (the dialog element itself) closes it.
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {open && (
        <div className="sheet__body">
          <div className="sheet__grip" aria-hidden />
          <header className="sheet__header">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
              <CloseIcon />
            </button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  )
}

/* ---------- Pickers ---------- */

export function DifficultyPicker({
  value,
  onChange,
}: {
  value: Difficulty
  onChange: (d: Difficulty) => void
}) {
  return (
    <div className="segmented segmented--difficulty" role="radiogroup" aria-label="Difficulty">
      {DIFFICULTIES.map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={value === d}
          className={`segmented__opt diff-${d}${value === d ? ' is-active' : ''}`}
          onClick={() => onChange(d)}
        >
          <span className="segmented__label">{d}</span>
          <span className="segmented__sub">+{DIFFICULTY_POINTS[d]} pts</span>
        </button>
      ))}
    </div>
  )
}

export function WeekdayPicker({
  value,
  onChange,
  weekStartsOn = 0,
}: {
  value: number[]
  onChange: (days: number[]) => void
  /** 0 = Monday first, 6 = Sunday first (display order only; values stay 0 = Monday). */
  weekStartsOn?: number
}) {
  const toggle = (d: number) =>
    onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort((a, b) => a - b))
  return (
    <div className="weekday-picker">
      <div className="weekday-picker__days" role="group" aria-label="Weekdays">
        {orderedWeekdays(weekStartsOn).map((i) => (
          <button
            key={i}
            type="button"
            aria-pressed={value.includes(i)}
            aria-label={WEEKDAY_SHORT[i]}
            className={`day-toggle${value.includes(i) ? ' is-on' : ''}`}
            onClick={() => toggle(i)}
          >
            {WEEKDAY_LETTER[i]}
          </button>
        ))}
      </div>
      <div className="weekday-picker__presets">
        <button type="button" className="chip-btn" onClick={() => onChange([0, 1, 2, 3, 4, 5, 6])}>
          Every day
        </button>
        <button type="button" className="chip-btn" onClick={() => onChange([0, 1, 2, 3, 4])}>
          Weekdays
        </button>
        <button type="button" className="chip-btn" onClick={() => onChange([5, 6])}>
          Weekends
        </button>
      </div>
    </div>
  )
}

/* ---------- Small display pieces ---------- */

export function WeekdayChips({ days }: { days: number[] }) {
  return (
    <span className="weekday-chips" aria-label={days.map((d) => WEEKDAY_SHORT[d]).join(', ')}>
      {WEEKDAY_LETTER.map((l, i) => (
        <span key={i} className={`weekday-chip${days.includes(i) ? ' is-on' : ''}`} aria-hidden>
          {l}
        </span>
      ))}
    </span>
  )
}

export function DifficultyBadge({ difficulty, points }: { difficulty: Difficulty; points?: number }) {
  return (
    <span className={`badge diff-${difficulty}`}>
      {difficulty}
      {points !== undefined && <span className="badge__pts">+{points}</span>}
    </span>
  )
}

export function Streak({ count, best }: { count: number; best?: number }) {
  return (
    <span className={`streak${count > 0 ? ' is-lit' : ''}`} title={`Current streak: ${count}`}>
      <FlameIcon size={16} />
      <span className="streak__count">{count}</span>
      {best !== undefined && <span className="streak__best">best {best}</span>}
    </span>
  )
}

export function EmptyState({
  title,
  body,
  action,
  art = '🌱',
}: {
  title: string
  body?: string
  action?: ReactNode
  art?: string
}) {
  return (
    <div className="empty">
      <div className="empty__art" aria-hidden>
        {art}
      </div>
      <p className="empty__title">{title}</p>
      {body && <p className="empty__body">{body}</p>}
      {action}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="notice notice--error" role="alert">
      <AlertIcon size={18} />
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="notice__btn" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  )
}

export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  )
}

export function Unavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      art="🔌"
      title="Couldn’t load this right now"
      body="Your data is safe — we just can’t reach the server."
      action={
        <button type="button" className="btn btn--soft" onClick={onRetry}>
          Try again
        </button>
      }
    />
  )
}
