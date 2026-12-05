import type { Difficulty, ISODate } from './api'

/** Format a Date as the user's LOCAL calendar date (never UTC). */
export function toLocalISODate(d: Date): ISODate {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Parse `YYYY-MM-DD` as a local date at midnight. */
export function parseLocalISODate(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}

export function addDays(d: Date, n: number): Date {
  const copy = new Date(d)
  copy.setDate(copy.getDate() + n)
  return copy
}

export function todayISO(): ISODate {
  return toLocalISODate(new Date())
}

export function yesterdayISO(): ISODate {
  return toLocalISODate(addDays(new Date(), -1))
}

/** Weekday index using the API convention: 0 = Monday … 6 = Sunday. */
export function apiWeekday(d: Date): number {
  return (d.getDay() + 6) % 7
}

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export const WEEKDAY_LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const

/** API weekday indexes (0 = Monday) in display order for a week starting on `weekStartsOn`. */
export function orderedWeekdays(weekStartsOn: number): number[] {
  return Array.from({ length: 7 }, (_, i) => (weekStartsOn + i) % 7)
}

export function describeWeekdays(days: number[]): string {
  const sorted = [...days].sort((a, b) => a - b)
  const key = sorted.join(',')
  if (key === '0,1,2,3,4,5,6') return 'Every day'
  if (key === '0,1,2,3,4') return 'Weekdays'
  if (key === '5,6') return 'Weekends'
  return sorted.map((d) => WEEKDAY_SHORT[d] ?? '?').join(', ')
}

export function formatLongDate(d: Date): { weekday: string; rest: string } {
  return {
    weekday: d.toLocaleDateString(undefined, { weekday: 'long' }),
    rest: d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' }),
  }
}

/** Human label for a due date relative to today: "Today", "Tomorrow", "Dec 9"... */
export function describeDueDate(due: ISODate): string {
  const today = parseLocalISODate(todayISO())
  const date = parseLocalISODate(due)
  const diff = Math.round((date.getTime() - today.getTime()) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  const sameYear = date.getFullYear() === today.getFullYear()
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

/** Sentence for a task's due date: "Due today", "Was due yesterday", "Due Dec 9", "No due date". */
export function dueLabel(due: ISODate | null, overdue: boolean): string {
  if (!due) return 'No due date'
  const described = describeDueDate(due)
  const relative = /^(Today|Tomorrow|Yesterday)$/.test(described) ? described.toLowerCase() : described
  return overdue ? `Was due ${relative}` : `Due ${relative}`
}

/** "6-day streak", or a nudge when there is none. */
export function streakText(count: number): string {
  if (count <= 0) return 'No streak yet'
  return count === 1 ? '1-day streak' : `${count}-day streak`
}

/** Points proposal from the product doc (D4); the API's `points` field is authoritative. */
export const DIFFICULTY_POINTS: Record<Difficulty, number> = { easy: 5, medium: 10, hard: 20 }
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard']
