// Pickers for language, country, timezone and goals. Used by the welcome flow and Settings.

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Goal, Language } from '../api'
import { CheckBox } from '../components/ui'
import { allTimezones, countryNames, deviceTimezone, fold, GOALS, LANGUAGES, languageEndonym } from './options'
import { useLocale } from '../i18n/LocaleProvider'

/** Red asterisk after a required field's label (the label text itself says nothing extra). */
export function RequiredMark() {
  return (
    <span className="req" aria-hidden>
      *
    </span>
  )
}

const countryFlags = import.meta.glob<string>('../../node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
})

function CountryFlag({ code, lazy = false }: { code: string; lazy?: boolean }) {
  return (
    <img
      className="country-flag"
      src={countryFlags[`../../node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`]}
      alt=""
      width={34}
      height={24}
      loading={lazy ? 'lazy' : 'eager'}
    />
  )
}

export function LanguagePicker({
  value,
  onChange,
  labelledBy,
}: {
  value: Language | null
  onChange: (lang: Language) => void
  labelledBy?: string
}) {
  return (
    <div className="choice-list" role="radiogroup" aria-labelledby={labelledBy}>
      {LANGUAGES.map((lang) => (
        <button
          key={lang}
          type="button"
          role="radio"
          aria-checked={value === lang}
          lang={lang}
          className="choice"
          onClick={() => onChange(lang)}
        >
          <CheckBox />
          <span className="choice__text">
            <span className="choice__label">{languageEndonym(lang)}</span>
          </span>
          <span className="choice__code" aria-hidden>
            {lang.toUpperCase()}
          </span>
        </button>
      ))}
    </div>
  )
}

export function CountryPicker({
  value,
  onChange,
  lang,
  labelledBy,
}: {
  value: string | null
  onChange: (code: string | null) => void
  /** Language used for the country names. */
  lang: string
  labelledBy?: string
}) {
  const { t } = useLocale()
  const names = useMemo(() => countryNames(lang), [lang])
  const [query, setQuery] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const searchId = useId()
  const groupName = useId()

  const filtered = useMemo(() => {
    const q = fold(query.trim())
    if (!q) return names
    return names.filter((c) => fold(c.name).includes(q) || c.code.toLowerCase() === q)
  }, [names, query])

  const selected = value ? names.find((c) => c.code === value) : undefined

  // Bring the preselected country into view when the picker first appears.
  useEffect(() => {
    const list = listRef.current
    const checked = list?.querySelector<HTMLElement>('input:checked')?.closest('label')
    if (list && checked) list.scrollTop = checked.offsetTop - list.clientHeight / 2 + checked.clientHeight / 2
    // Only on mount: later scrolling is the user's.
  }, [])

  return (
    <div className="country-picker">
      <div className="country-picker__selected" aria-live="polite">
        <span className="hint">{t('welcome.country.selected')}:</span>
        {selected ? (
          <>
            <CountryFlag code={selected.code} />
            <strong>{selected.name}</strong>
            <button type="button" className="text-btn" onClick={() => onChange(null)}>
              {t('welcome.country.clear')}
            </button>
          </>
        ) : (
          <span className="hint">{t('welcome.country.none')}</span>
        )}
      </div>
      <label className="visually-hidden" htmlFor={searchId}>
        {t('welcome.country.search')}
      </label>
      <input
        id={searchId}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('welcome.country.searchPlaceholder')}
        autoComplete="off"
        spellCheck={false}
      />
      <div className="country-list" role="radiogroup" aria-labelledby={labelledBy} ref={listRef}>
        {filtered.length === 0 && <p className="country-list__empty hint">{t('welcome.country.noMatch')}</p>}
        {filtered.map((c) => (
          <label key={c.code} className={`country-option${c.code === value ? ' is-on' : ''}`}>
            <input
              type="radio"
              className="visually-hidden"
              name={groupName}
              value={c.code}
              checked={c.code === value}
              onChange={() => onChange(c.code)}
            />
            <CountryFlag code={c.code} lazy />
            <span className="country-option__name">{c.name}</span>
          </label>
        ))}
      </div>
    </div>
  )
}

export function TimezoneSelect({ id, value, onChange }: { id?: string; value: string; onChange: (tz: string) => void }) {
  const { t } = useLocale()
  const zones = useMemo(() => {
    const list = allTimezones()
    return list.includes(value) ? list : [value, ...list]
  }, [value])
  const device = deviceTimezone()
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-required="true">
      {zones.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, ' ')}
          {z === device ? ` (${t('welcome.country.timezoneDevice')})` : ''}
        </option>
      ))}
    </select>
  )
}

export function GoalPicker({
  value,
  onChange,
  labelledBy,
}: {
  value: Goal[]
  onChange: (goals: Goal[]) => void
  labelledBy?: string
}) {
  const { t } = useLocale()
  const toggle = (goal: Goal) => {
    const next = value.includes(goal) ? value.filter((g) => g !== goal) : [...value, goal]
    onChange(GOALS.filter((g) => next.includes(g)))
  }
  return (
    <div className="goal-grid" role="group" aria-labelledby={labelledBy}>
      {GOALS.map((goal) => (
        <button
          key={goal}
          type="button"
          role="checkbox"
          aria-checked={value.includes(goal)}
          className="choice choice--goal"
          onClick={() => toggle(goal)}
        >
          <CheckBox shape="square" />
          <span className="choice__text">
            <span className="choice__label">{t(`welcome.goalLabels.${goal}.label`)}</span>
            <span className="choice__hint">{t(`welcome.goalLabels.${goal}.hint`)}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
