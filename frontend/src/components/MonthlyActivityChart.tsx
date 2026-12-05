import { useState } from 'react'
import type { MonthlyHabitActivity } from '../api'
import { useLocale } from '../i18n/LocaleProvider'

const colors = ['var(--pen)', '#c05a0a', '#008365', '#a047a0', '#66740e', '#b84963']
const dashes = [undefined, '5 3', '2 3', '7 2 2 2']
const plot = { left: 36, right: 342, top: 12, bottom: 157 }

export default function MonthlyActivityChart({ habits }: { habits: MonthlyHabitActivity[] }) {
  const l = useLocale()
  const { t } = l
  const [selectedId, setSelectedId] = useState('')
  const days = habits[0]?.daily_points
  if (!days?.length) return null

  const seriesById = [...habits].sort((a, b) => a.id - b.id)
  const styles = new Map(seriesById.map((habit, index) => [habit.id, {
    stroke: colors[index % colors.length],
    strokeDasharray: dashes[(index + Math.floor(index / colors.length)) % dashes.length],
  }]))
  const dayTicks = [...new Set([0, ...[6, 13, 20, 27].filter((index) => index < days.length - 3), days.length - 1])]
  const maxPoints = Math.max(...habits.map((habit) => habit.points))
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, maxPoints / 4)))
  const step = ([1, 2, 5, 10].find((candidate) => candidate * magnitude >= maxPoints / 4) ?? 10) * magnitude
  const tickCount = Math.max(1, Math.ceil(maxPoints / step))
  const x = (index: number) => days.length === 1
    ? (plot.left + plot.right) / 2
    : plot.left + index * (plot.right - plot.left) / (days.length - 1)
  const y = (points: number) => plot.bottom - points * (plot.bottom - plot.top) / (tickCount * step)
  const selected = habits.find((habit) => String(habit.id) === selectedId)
  const visible = selected ? [selected] : seriesById

  return (
    <section className="monthly-activity__results" aria-label={t('activity.cumulativePoints')}>
      <figure className="monthly-activity__figure">
        <figcaption>{t('activity.cumulativePoints')}</figcaption>
        <svg className="monthly-activity__plot" viewBox="0 0 360 182" role="img" aria-label={t('activity.chartLabel')}>
          {Array.from({ length: tickCount + 1 }, (_, index) => {
            const points = index * step
            return (
              <g key={points}>
                <line x1={plot.left} x2={plot.right} y1={y(points)} y2={y(points)} />
                <text x={plot.left - 7} y={y(points)} textAnchor="end" dominantBaseline="middle">{l.number(points)}</text>
              </g>
            )
          })}
          {dayTicks.map((index) => (
            <text key={index} x={x(index)} y={plot.bottom + 17} textAnchor="middle">
              {l.number(index + 1)}
            </text>
          ))}
          {visible.map((habit) => (
            <g key={habit.id} {...styles.get(habit.id)}>
              <polyline points={habit.daily_points.map((day, index) => `${x(index)},${y(day.points)}`).join(' ')} />
              {habit.daily_points.map((day, index) => (
                day.points > (habit.daily_points[index - 1]?.points ?? 0) || index === days.length - 1
                  ? <circle key={day.date} cx={x(index)} cy={y(day.points)} r="2.4" fill={styles.get(habit.id)?.stroke} />
                  : null
              ))}
            </g>
          ))}
        </svg>
        <span className="monthly-activity__day-axis">{t('activity.dayOfMonth')}</span>
      </figure>

      {habits.length > 1 && (
        <label className="field">
          <span className="field__label">{t('activity.habitSeries')}</span>
          <select value={selected?.id ?? ''} onChange={(event) => setSelectedId(event.target.value)}>
            <option value="">{t('activity.allHabits')}</option>
            {habits.map((habit) => <option key={habit.id} value={habit.id}>{habit.name}</option>)}
          </select>
        </label>
      )}

      <ol className="monthly-activity__ranking" role="list" aria-label={t('activity.rankings')}>
        {habits.map((habit) => (
          <li key={habit.id}>
            <details className="monthly-activity__row">
              <summary>
                <svg className="monthly-activity__swatch" width="24" height="10" aria-hidden="true">
                  <line x1="0" x2="24" y1="5" y2="5" {...styles.get(habit.id)} />
                </svg>
                <strong className="monthly-activity__name">{habit.name}</strong>
                <span className="monthly-activity__values">
                  <strong>{t('difficulty.points', { count: habit.points })}</strong>
                  <span>{t('activity.completed', { count: habit.count })}</span>
                </span>
              </summary>
              <table className="monthly-activity__daily" aria-label={habit.name}>
                <thead>
                  <tr><th scope="col">{t('activity.dayOfMonth')}</th><th scope="col">{t('activity.cumulativePoints')}</th></tr>
                </thead>
                <tbody>
                  {habit.daily_points.map((day) => (
                    <tr key={day.date}>
                      <th scope="row">
                        <time dateTime={day.date}>
                          {l.date(new Date(`${day.date}T00:00:00Z`), {
                            calendar: 'gregory', month: 'short', day: 'numeric', timeZone: 'UTC',
                          })}
                        </time>
                      </th>
                      <td>{l.number(day.points)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </li>
        ))}
      </ol>
    </section>
  )
}
