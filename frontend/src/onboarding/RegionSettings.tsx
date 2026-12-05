// Settings card: language, country and goals (the welcome form's answers, editable later).

import { useId, useState, type FormEvent } from 'react'
import { api, type Goal, type Language } from '../api'
import { useAuth, useMe } from '../auth'
import { useToast } from '../components/toast'
import { ErrorNotice } from '../components/ui'
import { CountryPicker, GoalPicker } from './fields'
import { LANGUAGES, languageEndonym } from './options'
import { useLocale } from '../i18n/LocaleProvider'
import { detectRegion, localeTag, regionWeekStart, regionalFormatLocale } from '../i18n/locale'
import { numberFormat } from '../i18n/format'

export function RegionSettings() {
  const user = useMe()
  const { t, deviceLanguage, errorMessage } = useLocale()
  const { setUser } = useAuth()
  const toast = useToast()
  const language = user.language
  const [country, setCountry] = useState<string | null>(user.country)
  const [goals, setGoals] = useState<Goal[]>(user.goals)
  const [switchingLanguage, setSwitchingLanguage] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ids = { language: useId(), country: useId(), goals: useId() }

  const changeLanguage = async (next: Language | null) => {
    if (next === language || busy || switchingLanguage) return
    setSwitchingLanguage(true)
    setError(null)
    setUser({ ...user, language: next })
    try {
      setUser(await api.updateMe({ language: next }))
    } catch (err) {
      setUser(user)
      setError(errorMessage(err))
    } finally {
      setSwitchingLanguage(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || switchingLanguage) return
    setBusy(true)
    setError(null)
    try {
      const previousDefault = regionWeekStart(user.country ?? detectRegion())
      const nextDefault = regionWeekStart(country ?? detectRegion())
      const updateWeekStart = country !== user.country && user.week_starts_on === previousDefault
      setUser(await api.updateMe({
        country,
        goals,
        ...(updateWeekStart ? { week_starts_on: nextDefault } : {}),
      }))
      toast({ message: t('welcome.settings.saved'), kind: 'success' })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const options: { value: Language | null; label: string }[] = [
    { value: null, label: `${t('welcome.settings.languageDevice')} (${languageEndonym(deviceLanguage)})` },
    ...LANGUAGES.map((l) => ({ value: l, label: languageEndonym(l) })),
  ]

  const previewLocale = regionalFormatLocale(localeTag(language ?? deviceLanguage, country ?? detectRegion()))
  const preview = t('settings.regionPreview', {
    date: new Intl.DateTimeFormat(previewLocale, { dateStyle: 'short' }).format(new Date(2026, 11, 31)),
    number: numberFormat(previewLocale).format(12345.67),
  })

  return (
    <section className="settings-group">
      <div className="settings-group__intro">
        <h2>{t('welcome.settings.title')}</h2>
        <p className="hint">{t('welcome.settings.description')}</p>
      </div>
      <div className="settings-group__body">
        <form className="form" noValidate onSubmit={(e) => void submit(e)}>
          <div className="field">
            <span className="field__label" id={ids.language}>
              {t('welcome.settings.languageLabel')}
            </span>
            <div className="segmented segmented--wrap" role="radiogroup" aria-labelledby={ids.language}>
              {options.map((o) => (
                <button
                  key={o.value ?? 'device'}
                  type="button"
                  role="radio"
                  aria-checked={language === o.value}
                  lang={o.value ?? undefined}
                  className={`segmented__opt${language === o.value ? ' is-active' : ''}`}
                  disabled={busy || switchingLanguage}
                  onClick={() => void changeLanguage(o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field__label" id={ids.country}>
              {t('welcome.settings.countryLabel')}
            </span>
            <CountryPicker
              value={country}
              onChange={setCountry}
              lang={language ?? deviceLanguage}
              labelledBy={ids.country}
            />
          </div>

          <div className="field">
            <span className="field__label" id={ids.goals}>
              {t('welcome.settings.goalsLabel')}
            </span>
            <GoalPicker value={goals} onChange={setGoals} labelledBy={ids.goals} />
          </div>

          <p className="hint">{preview}</p>
          {error && <ErrorNotice message={error} />}
          <div className="button-row">
            <button type="submit" className="btn btn--primary" disabled={busy || switchingLanguage}>
              {busy ? t('welcome.settings.saving') : t('welcome.settings.save')}
            </button>
          </div>
        </form>
      </div>
    </section>
  )
}
