import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, NetworkError, type MonthlyActivity } from '../api'
import { ChevronLeftIcon } from '../components/icons'
import { EmptyState, ErrorNotice, SkeletonList, Unavailable } from '../components/ui'
import { useDocumentTitle, useLocale } from '../i18n/LocaleProvider'
import { useReloadSignal } from '../reload'

interface ActivityResult {
  key: string
  data?: MonthlyActivity
  error?: unknown
}

export default function MonthlyActivityPage() {
  const l = useLocale()
  const { t } = l
  useDocumentTitle('activity.title')
  const reload = useReloadSignal()
  const [month, setMonth] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [weakestFirst, setWeakestFirst] = useState(false)
  const [result, setResult] = useState<ActivityResult>()
  const key = `${month ?? ''}:${reload}:${attempt}`

  useEffect(() => {
    let ignore = false
    void api.monthlyActivity(month).then(
      (data) => {
        if (!ignore) setResult({ key, data })
      },
      (error: unknown) => {
        if (!ignore) setResult((previous) => ({ key, data: previous?.data, error }))
      },
    )
    return () => {
      ignore = true
    }
  }, [key, month])

  const retry = () => setAttempt((n) => n + 1)
  const data = result?.data
  const loading = result?.key !== key
  const error = result?.error
  const collator = new Intl.Collator(l.locale)
  const habits = [...(data?.habits ?? [])].sort((a, b) =>
    (weakestFirst ? a.points - b.points : b.points - a.points) ||
    collator.compare(a.name, b.name) ||
    a.id - b.id,
  )
  const maxPoints = habits.reduce((max, habit) => Math.max(max, habit.points), 0)

  return (
    <div className="page monthly-activity">
      <header>
        <Link to="/me" className="text-btn monthly-activity__back">
          <ChevronLeftIcon size={18} /> {t('settings.back')}
        </Link>
        <h1>{t('activity.title')}</h1>
        <p className="page__lede">{t('activity.scoring')}</p>
      </header>

      {data && (
        <div className="monthly-activity__filters">
          <MonthFields data={data} value={month ?? data.month} onChange={setMonth} />
          <label className="field">
            <span className="field__label">{t('activity.sort')}</span>
            <select
              value={weakestFirst ? 'weakest' : 'strongest'}
              onChange={(e) => setWeakestFirst(e.target.value === 'weakest')}
            >
              <option value="strongest">{t('activity.strongest')}</option>
              <option value="weakest">{t('activity.weakest')}</option>
            </select>
          </label>
        </div>
      )}

      {loading ? (
        <div role="status">
          <span className="visually-hidden">{t('common.loading')}</span>
          <SkeletonList />
        </div>
      ) : error instanceof NetworkError ? (
        <Unavailable onRetry={retry} />
      ) : error != null ? (
        <ErrorNotice message={l.errorMessage(error)} onRetry={retry} />
      ) : habits.length === 0 ? (
        <div role="status">
          <EmptyState title={t('activity.empty')} />
        </div>
      ) : (
        <ol className="monthly-activity__chart" role="list" aria-label={t('activity.title')}>
          {habits.map((habit) => (
            <li key={habit.id} className="monthly-activity__row">
              <strong className="monthly-activity__name">{habit.name}</strong>
              <div className="monthly-activity__values">
                <strong>{t('difficulty.points', { count: habit.points })}</strong>
                <span>{t('activity.completed', { count: habit.count })}</span>
              </div>
              <div className="monthly-activity__track" aria-hidden="true">
                <div className="monthly-activity__bar" style={{ width: `${(habit.points / maxPoints) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function MonthFields({
  data,
  value,
  onChange,
}: {
  data: MonthlyActivity
  value: string
  onChange: (month: string) => void
}) {
  const l = useLocale()
  const { t } = l
  const [year, month] = value.split('-')
  const firstYear = Number(data.first_month.slice(0, 4))
  const lastYear = Number(data.last_month.slice(0, 4))
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => String(lastYear - i).padStart(4, '0'))

  const changeYear = (next: string) => {
    const candidate = `${next}-${month}`
    if (candidate < data.first_month) onChange(data.first_month)
    else if (candidate > data.last_month) onChange(data.last_month)
    else onChange(candidate)
  }

  return (
    <>
      <label className="field">
        <span className="field__label">{t('activity.month')}</span>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {months.map((option) => (
            <option key={option} value={option} disabled={option < data.first_month || option > data.last_month}>
              {l.capitalize(l.date(new Date(`${option}-01T00:00:00Z`), {
                calendar: 'gregory', month: 'long', timeZone: 'UTC',
              }))}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">{t('activity.year')}</span>
        <select value={year} onChange={(e) => changeYear(e.target.value)}>
          {years.map((option) => (
            <option key={option} value={option}>
              {l.date(new Date(`${option}-01-01T00:00:00Z`), { calendar: 'gregory', year: 'numeric', timeZone: 'UTC' })}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
