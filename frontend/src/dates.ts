import type { Difficulty, ISODate } from './api'
import type { Localizer } from './i18n/LocaleProvider'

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

/** API weekday indexes (0 = Monday) in display order for a week starting on `weekStartsOn`. */
export function orderedWeekdays(weekStartsOn: number): number[] {
  return Array.from({ length: 7 }, (_, i) => (weekStartsOn + i) % 7)
}

/** "Every day", "Weekdays", "Weekends", or the days listed in the user's week order. */
export function describeWeekdays(days: number[], l: Localizer): string {
  const key = [...days].sort((a, b) => a - b).join(',')
  if (key === '0,1,2,3,4,5,6') return l.t('weekdays.everyDay')
  if (key === '0,1,2,3,4') return l.t('weekdays.weekdays')
  if (key === '5,6') return l.t('weekdays.weekends')
  const names = orderedWeekdays(l.weekStartsOn)
    .filter((d) => days.includes(d))
    .map((d) => l.weekday(d, 'short'))
  return new Intl.ListFormat(l.locale, { type: 'unit', style: 'short' }).format(names)
}

/** "Saturday" + "December 5" (order and wording follow the locale). */
export function formatLongDate(d: Date, l: Localizer): { weekday: string; rest: string } {
  return {
    weekday: l.capitalize(l.date(d, { weekday: 'long' })),
    rest: l.date(d, { month: 'long', day: 'numeric' }),
  }
}

/** Sentence for a task's due date: "Due today", "Was due yesterday", "Due Dec 9", "No due date". */
export function dueLabel(due: ISODate | null, overdue: boolean, l: Localizer): string {
  if (!due) return l.t('due.none')
  const today = parseLocalISODate(todayISO())
  const date = parseLocalISODate(due)
  const diff = Math.round((date.getTime() - today.getTime()) / 86_400_000)
  const when = diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff === -1 ? 'yesterday' : 'other'
  const sameYear = date.getFullYear() === today.getFullYear()
  const formatted = l.date(date, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
  return l.t(overdue ? 'due.overdue' : 'due.upcoming', { when, date: formatted })
}

/** "6-day streak", or a nudge when there is none. */
export function streakText(count: number, l: Localizer): string {
  return count <= 0 ? l.t('streak.none') : l.t('streak.days', { count })
}

/** Points proposal from the product doc (D4); the API's `points` field is authoritative. */
export const DIFFICULTY_POINTS: Record<Difficulty, number> = { easy: 5, medium: 10, hard: 20 }
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard']
