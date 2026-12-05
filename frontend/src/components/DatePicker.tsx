import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { addDays, apiWeekday, orderedWeekdays, parseLocalISODate, todayISO, toLocalISODate } from '../dates'
import type { ControlAria } from '../forms/Field'
import { useLocale } from '../i18n/LocaleProvider'
import { CalendarIcon, ChevronLeftIcon, CloseIcon } from './icons'

function isCalendarYear(year: number): boolean {
  return Number.isInteger(year) && year >= 1 && year <= 9999
}

function moveMonth(date: Date, amount: number): Date {
  const next = new Date(date)
  next.setDate(1)
  next.setMonth(next.getMonth() + amount + 1, 0)
  next.setDate(Math.min(date.getDate(), next.getDate()))
  return next
}

export function DatePicker({ id, value, onChange, onBlur, ...aria }: ControlAria & {
  id: string
  value: string
  onChange: (value: string) => void
  onBlur: () => void
}) {
  const l = useLocale()
  const { t, weekStartsOn } = l
  const [active, setActive] = useState<Date | null>(null)
  const [yearInput, setYearInput] = useState<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const activeDay = useRef<HTMLButtonElement>(null)
  const focusDay = useRef(false)
  const calendarId = `${id}-calendar`
  const monthId = `${id}-month`
  const today = todayISO()

  useLayoutEffect(() => {
    if (!active || !focusDay.current) return
    focusDay.current = false
    activeDay.current?.focus()
  }, [active])

  function close() {
    trigger.current?.focus()
    setActive(null)
    setYearInput(null)
  }

  function select(next: string) {
    onChange(next)
    close()
  }

  function weekOffset(date: Date) {
    return (apiWeekday(date) - weekStartsOn + 7) % 7
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    let next: Date
    switch (event.key) {
      case 'ArrowLeft':
        next = addDays(date, -1)
        break
      case 'ArrowRight':
        next = addDays(date, 1)
        break
      case 'ArrowUp':
        next = addDays(date, -7)
        break
      case 'ArrowDown':
        next = addDays(date, 7)
        break
      case 'Home':
        next = addDays(date, -weekOffset(date))
        break
      case 'End':
        next = addDays(date, 6 - weekOffset(date))
        break
      case 'PageUp':
        next = moveMonth(date, event.shiftKey ? -12 : -1)
        break
      case 'PageDown':
        next = moveMonth(date, event.shiftKey ? 12 : 1)
        break
      default: return
    }
    event.preventDefault()
    if (!isCalendarYear(next.getFullYear())) return
    focusDay.current = true
    setActive(next)
  }

  const monthStart = active && addDays(active, 1 - active.getDate())
  const gridStart = monthStart && addDays(monthStart, -weekOffset(monthStart))
  const year = active?.getFullYear()
  const month = active?.getMonth()

  return (
    <div
      className="date-picker"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return
        onBlur()
      }}
      onKeyDown={(event) => {
        if (!active || event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <div className="date-row">
        <button
          {...aria}
          id={id}
          ref={trigger}
          type="button"
          className="date-picker__trigger"
          aria-labelledby={`${id}-label ${id}-value`}
          aria-expanded={active !== null}
          aria-controls={active ? calendarId : undefined}
          onClick={() => {
            if (active) {
              close()
            } else {
              focusDay.current = true
              setActive(parseLocalISODate(value || today))
            }
          }}
        >
          <span id={`${id}-value`} className={value ? undefined : 'muted'}>
            {value ? l.date(parseLocalISODate(value), { dateStyle: 'short' }) : t('calendar.chooseDate')}
          </span>
          <CalendarIcon size={20} />
        </button>
        {value && (
          <button type="button" className="icon-btn" aria-label={t('tasks.clearDueDate')} onClick={() => select('')}>
            <CloseIcon size={18} />
          </button>
        )}
      </div>
      {active && gridStart && year !== undefined && month !== undefined && (
        <div className="date-picker__panel" id={calendarId}>
          <div className="date-picker__header">
            <span id={monthId} className="visually-hidden" aria-live="polite">
              {l.capitalize(l.date(active, { month: 'long', year: 'numeric' }))}
            </span>
            <select
              aria-label={t('calendar.month')}
              value={month}
              onChange={(event) => setActive(moveMonth(active, Number(event.currentTarget.value) - month))}
            >
              {Array.from({ length: 12 }, (_, index) => (
                <option key={index} value={index}>
                  {l.capitalize(l.date(new Date(2024, index, 1), { month: 'long' }))}
                </option>
              ))}
            </select>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={9999}
              aria-label={t('calendar.year')}
              value={yearInput ?? year}
              onChange={(event) => {
                const nextYear = event.currentTarget.valueAsNumber
                setYearInput(event.currentTarget.value)
                if (isCalendarYear(nextYear)) setActive(moveMonth(active, (nextYear - year) * 12))
              }}
              onBlur={() => setYearInput(null)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  setYearInput(null)
                  activeDay.current?.focus()
                }
              }}
            />
            <button type="button" className="icon-btn" aria-label={t('calendar.previousMonth')} disabled={year === 1 && month === 0} onClick={() => setActive(moveMonth(active, -1))}>
              <ChevronLeftIcon size={18} />
            </button>
            <button type="button" className="icon-btn date-picker__next" aria-label={t('calendar.nextMonth')} disabled={year === 9999 && month === 11} onClick={() => setActive(moveMonth(active, 1))}>
              <ChevronLeftIcon size={18} />
            </button>
          </div>
          <div className="date-picker__grid" key={year * 12 + month} role="grid" aria-labelledby={monthId}>
            <div className="date-picker__week" role="row">
              {orderedWeekdays(weekStartsOn).map((day) => (
                <span key={day} role="columnheader" aria-label={l.weekday(day, 'long')}>
                  {l.weekday(day, 'short')}
                </span>
              ))}
            </div>
            {Array.from({ length: 6 }, (_, week) => (
              <div className="date-picker__week" role="row" key={week}>
                {Array.from({ length: 7 }, (_, day) => {
                  const date = addDays(gridStart, week * 7 + day)
                  const iso = toLocalISODate(date)
                  const isActive = date.getTime() === active.getTime()
                  return (
                    <div key={day} role="gridcell" aria-selected={iso === value}>
                      <button
                        type="button"
                        ref={isActive ? activeDay : undefined}
                        tabIndex={isActive ? 0 : -1}
                        disabled={!isCalendarYear(date.getFullYear())}
                        className={`date-picker__day${date.getMonth() === active.getMonth() ? '' : ' is-outside'}`}
                        aria-current={iso === today ? 'date' : undefined}
                        aria-label={l.date(date, { dateStyle: 'full' })}
                        onKeyDown={(event) => navigate(event, date)}
                        onClick={() => select(iso)}
                      >
                        {l.number(date.getDate())}
                      </button>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
