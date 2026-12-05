// Settings card: language, country and goals (the welcome form's answers, editable later).

import { useId, useState, type FormEvent } from 'react'
import { api, errorMessage, type Goal, type Language } from '../api'
import { useAuth, useMe } from '../auth'
import { useToast } from '../components/toast'
import { ErrorNotice } from '../components/ui'
import { CountryPicker, GoalPicker } from './fields'
import { browserLanguage, LANGUAGES, languageEndonym } from './options'
import { welcomeStrings } from './strings'

const t = welcomeStrings.settings

export function RegionSettings() {
  const user = useMe()
  const { setUser } = useAuth()
  const toast = useToast()
  const [language, setLanguage] = useState<Language | null>(user.language)
  const [country, setCountry] = useState<string | null>(user.country)
  const [goals, setGoals] = useState<Goal[]>(user.goals)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ids = { language: useId(), country: useId(), goals: useId() }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setUser(await api.updateMe({ language, country, goals }))
      toast({ message: t.saved, kind: 'success' })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const options: { value: Language | null; label: string }[] = [
    { value: null, label: `${t.languageDevice} (${languageEndonym(browserLanguage())})` },
    ...LANGUAGES.map((l) => ({ value: l, label: languageEndonym(l) })),
  ]

  return (
    <section className="settings-group">
      <div className="settings-group__intro">
        <h2>{t.title}</h2>
        <p className="hint">{t.description}</p>
      </div>
      <div className="settings-group__body">
        <form className="form" noValidate onSubmit={(e) => void submit(e)}>
          <div className="field">
            <span className="field__label" id={ids.language}>
              {t.languageLabel}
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
                  onClick={() => setLanguage(o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field__label" id={ids.country}>
              {t.countryLabel}
            </span>
            <CountryPicker
              value={country}
              onChange={setCountry}
              lang={language ?? browserLanguage()}
              labelledBy={ids.country}
            />
          </div>

          <div className="field">
            <span className="field__label" id={ids.goals}>
              {t.goalsLabel}
            </span>
            <GoalPicker value={goals} onChange={setGoals} labelledBy={ids.goals} />
          </div>

          {error && <ErrorNotice message={error} />}
          <div className="button-row">
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? t.saving : t.save}
            </button>
          </div>
        </form>
      </div>
    </section>
  )
}
