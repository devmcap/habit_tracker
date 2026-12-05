import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { Difficulty } from '../api'
import { DIFFICULTIES, DIFFICULTY_POINTS, orderedWeekdays } from '../dates'
import { useLocale, type MessageKey } from '../i18n/LocaleProvider'
import { AlertIcon, CheckIcon, CloseIcon } from './icons'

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
  const { t } = useLocale()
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
            <button type="button" className="icon-btn" aria-label={t('common.close')} onClick={onClose}>
              <CloseIcon />
            </button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  )
}

/* ---------- Tally: the app's signature mark ---------- */

/** Small deterministic wobble so strokes look drawn by hand, not stamped. */
function wobble(i: number, amount: number): number {
  return (((i * 37 + 11) % 7) / 6 - 0.5) * amount
}

/**
 * Tally marks in groups of five (four strokes, the fifth crossing them).
 * `done` strokes are inked; the rest are faint pencil guides waiting to be inked.
 */
export function Tally({ done, total, height = 30 }: { done: number; total: number; height?: number }) {
  if (total <= 0) return null
  const step = 7
  const groupGap = 10
  const groups = Math.ceil(total / 5)
  const width = groups * (3 * step + groupGap) - groupGap + 8
  const strokes = Array.from({ length: total }, (_, i) => {
    const g = Math.floor(i / 5)
    const k = i % 5
    const gx = 4 + g * (3 * step + groupGap)
    if (k === 4) {
      // Cross-stroke over the four verticals.
      return `M${gx - 3} ${21 + wobble(i, 2)}L${gx + 3 * step + 3} ${8 + wobble(i + 3, 2)}`
    }
    const x = gx + k * step
    return `M${x + wobble(i, 1.4)} ${4 + wobble(i + 1, 1.5)}L${x + wobble(i + 2, 1.4)} ${26 + wobble(i + 4, 1.5)}`
  })
  return (
    <svg
      className="tally"
      viewBox={`0 0 ${width} 30`}
      width={(width * height) / 30}
      height={height}
      aria-hidden
      focusable={false}
    >
      {strokes.map((d, i) => (
        <g key={i}>
          <path className="tally__guide" d={d} />
          <path className={`tally__ink${i < done ? ' is-inked' : ''}`} d={d} pathLength={1} />
        </g>
      ))}
    </svg>
  )
}

/** The visual check box used inside toggle buttons. Round for habits, square for tasks. */
export function CheckBox({ shape = 'round' }: { shape?: 'round' | 'square' }) {
  return (
    <span className={`checkbox checkbox--${shape}`} aria-hidden>
      <CheckIcon size={shape === 'round' ? 18 : 16} />
    </span>
  )
}

/* ---------- Pickers ---------- */

/** Difficulty drawn as 1–3 strokes, echoing the tally. */
export function DifficultyStrokes({ difficulty }: { difficulty: Difficulty }) {
  const n = DIFFICULTIES.indexOf(difficulty) + 1
  return (
    <svg className="strokes" viewBox="0 0 16 14" width="16" height="14" aria-hidden focusable={false}>
      {[0, 1, 2].map((i) => (
        <path key={i} className={i < n ? 'is-on' : undefined} d={`M${3 + i * 5} 2v10`} />
      ))}
    </svg>
  )
}

const DIFFICULTY_LABEL: Record<Difficulty, MessageKey> = {
  easy: 'difficulty.easy',
  medium: 'difficulty.medium',
  hard: 'difficulty.hard',
}

export function DifficultyPicker({
  value,
  onChange,
}: {
  value: Difficulty
  onChange: (d: Difficulty) => void
}) {
  const { t } = useLocale()
  return (
    <div className="segmented segmented--difficulty" role="radiogroup" aria-label={t('difficulty.label')}>
      {DIFFICULTIES.map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={value === d}
          className={`segmented__opt${value === d ? ' is-active' : ''}`}
          onClick={() => onChange(d)}
        >
          <DifficultyStrokes difficulty={d} />
          <span className="segmented__label">{t(DIFFICULTY_LABEL[d])}</span>
          <span className="segmented__sub">{t('difficulty.points', { count: DIFFICULTY_POINTS[d] })}</span>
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
  const l = useLocale()
  const toggle = (d: number) =>
    onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort((a, b) => a - b))
  return (
    <div className="weekday-picker">
      <div className="weekday-picker__days" role="group" aria-label={l.t('weekdays.group')}>
        {orderedWeekdays(weekStartsOn).map((i) => (
          <button
            key={i}
            type="button"
            aria-pressed={value.includes(i)}
            aria-label={l.weekday(i, 'long')}
            className={`day-toggle${value.includes(i) ? ' is-on' : ''}`}
            onClick={() => toggle(i)}
          >
            {l.weekday(i, 'narrow')}
          </button>
        ))}
      </div>
      <div className="presets">
        <button type="button" className="preset" onClick={() => onChange([0, 1, 2, 3, 4, 5, 6])}>
          {l.t('weekdays.everyDay')}
        </button>
        <button type="button" className="preset" onClick={() => onChange([0, 1, 2, 3, 4])}>
          {l.t('weekdays.weekdays')}
        </button>
        <button type="button" className="preset" onClick={() => onChange([5, 6])}>
          {l.t('weekdays.weekends')}
        </button>
      </div>
    </div>
  )
}

/* ---------- Small display pieces ---------- */

/** The week as seven letters: scheduled days inked, the rest faint. */
export function WeekSchedule({ days, weekStartsOn = 0 }: { days: number[]; weekStartsOn?: number }) {
  const l = useLocale()
  const names = orderedWeekdays(weekStartsOn)
    .filter((d) => days.includes(d))
    .map((d) => l.weekday(d, 'long'))
  const list = new Intl.ListFormat(l.locale, { type: 'conjunction' }).format(names)
  return (
    <span className="week" aria-label={l.t('weekdays.scheduledOn', { days: list })} role="img">
      {orderedWeekdays(weekStartsOn).map((i) => (
        <span key={i} className={`week__day${days.includes(i) ? ' is-on' : ''}`} aria-hidden>
          {l.weekday(i, 'narrow')}
        </span>
      ))}
    </span>
  )
}

export function DifficultyLabel({ difficulty, points }: { difficulty: Difficulty; points: number }) {
  const { t } = useLocale()
  return (
    <span className="difficulty">
      <DifficultyStrokes difficulty={difficulty} />
      {t('difficulty.summary', { difficulty: t(DIFFICULTY_LABEL[difficulty]), points })}
    </span>
  )
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string
  body?: string
  action?: ReactNode
}) {
  return (
    <div className="empty">
      <Tally done={0} total={5} height={24} />
      <p className="empty__title">{title}</p>
      {body && <p className="empty__body">{body}</p>}
      {action && <div className="empty__action">{action}</div>}
    </div>
  )
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useLocale()
  return (
    <div className="notice" role="alert">
      <AlertIcon size={18} />
      <span className="notice__text">{message}</span>
      {onRetry && (
        <button type="button" className="text-btn" onClick={onRetry}>
          {t('common.retry')}
        </button>
      )}
    </div>
  )
}

export function SkeletonList({ rows = 3 }: { rows?: number }) {
  const { t } = useLocale()
  return (
    <div className="skeleton-list" aria-busy="true" aria-label={t('common.loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row" style={{ animationDelay: `${i * 140}ms` }}>
          <span className="skeleton skeleton--box" />
          <span className="skeleton-row__lines">
            <span className="skeleton" style={{ width: `${62 - ((i * 17) % 30)}%` }} />
            <span className="skeleton skeleton--short" />
          </span>
        </div>
      ))}
    </div>
  )
}

export function Unavailable({ onRetry }: { onRetry: () => void }) {
  const { t } = useLocale()
  return (
    <EmptyState
      title={t('unavailable.title')}
      body={t('unavailable.body')}
      action={
        <button type="button" className="btn btn--secondary" onClick={onRetry}>
          {t('common.tryAgain')}
        </button>
      }
    />
  )
}
