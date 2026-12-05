// Welcome flow for new accounts (and any user not onboarded yet): language, name,
// country + timezone, goals, starter habits, done. One question per screen; the
// answers are sent together at the end with POST /me/onboarding.

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { api, type Goal, type Language } from '../api'
import { useAuth, useMe } from '../auth'
import { ChevronLeftIcon, TallyMark } from '../components/icons'
import { CheckBox, DifficultyStrokes, ErrorNotice, Tally } from '../components/ui'
import { describeWeekdays } from '../dates'
import { CountryPicker, GoalPicker, LanguagePicker, RequiredMark, TimezoneSelect } from '../onboarding/fields'
import {
  browserCountry,
  deviceTimezone,
  suggestStarterHabits,
  type StarterHabitId,
} from '../onboarding/options'
import { useDocumentTitle, useLocale } from '../i18n/LocaleProvider'
import { detectRegion, regionWeekStart } from '../i18n/locale'

const STEPS = ['language', 'name', 'country', 'goals', 'habits'] as const
type Step = (typeof STEPS)[number] | 'done'

export default function WelcomePage() {
  const user = useMe()
  const l = useLocale()
  const { t, errorMessage, setWelcomeLocale } = l
  useDocumentTitle(null)
  const { setUser } = useAuth()
  const navigate = useNavigate()
  // Decided once: finishing the flow flips `onboarded`, but we still want the "done" screen.
  const [alreadyOnboarded] = useState(user.onboarded)

  const [step, setStep] = useState<Step>('language')
  const [language, setLanguage] = useState<Language>(l.language)
  const [name, setName] = useState(user.display_name)
  const [nameError, setNameError] = useState(false)
  const [country, setCountry] = useState<string | null>(user.country ?? browserCountry())
  const [timezone, setTimezone] = useState(deviceTimezone())
  const [goals, setGoals] = useState<Goal[]>(user.goals)
  const [unticked, setUnticked] = useState<Set<StarterHabitId>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState(0)

  const titleRef = useRef<HTMLHeadingElement>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  const ids = { title: useId(), name: useId(), nameError: useId(), timezone: useId(), country: useId() }

  const suggestions = useMemo(() => suggestStarterHabits(goals), [goals])
  const chosenHabits = suggestions.filter((h) => !unticked.has(h.id))

  useEffect(() => {
    if (!alreadyOnboarded) setWelcomeLocale({ language, country })
  }, [alreadyOnboarded, country, language, setWelcomeLocale])

  useEffect(() => () => setWelcomeLocale(null), [setWelcomeLocale])

  // Move focus to the new question so screen readers announce it.
  useEffect(() => {
    titleRef.current?.focus()
  }, [step])

  if (alreadyOnboarded) return <Navigate to="/" replace />

  const index = step === 'done' ? STEPS.length : STEPS.indexOf(step)
  const goTo = (i: number) => {
    setError(null)
    setStep(STEPS[i] ?? 'done')
  }

  const finish = async (withHabits: boolean) => {
    setBusy(true)
    setError(null)
    const starter = withHabits ? chosenHabits : []
    try {
      const updated = await api.completeOnboarding({
        display_name: name.trim(),
        country,
        language,
        timezone,
        week_starts_on: regionWeekStart(country ?? detectRegion(), language),
        goals,
        starter_habits: starter.map((h) => ({ name: t(`welcome.starterHabits.${h.id}`), weekdays: h.weekdays, difficulty: h.difficulty })),
      })
      setCreated(starter.length)
      setStep('done')
      setUser(updated)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const next = (e: FormEvent) => {
    e.preventDefault()
    if (step === 'name' && name.trim() === '') {
      setNameError(true)
      nameInputRef.current?.focus()
      return
    }
    if (step === 'habits') return void finish(true)
    goTo(index + 1)
  }

  // Skipping an optional question means "no answer", not "keep the suggestion".
  const skip = () => {
    if (step === 'habits') return void finish(false)
    if (step === 'country') setCountry(null)
    if (step === 'goals') setGoals([])
    goTo(index + 1)
  }

  if (step === 'done') {
    return (
      <WelcomeFrame>
        <div className="welcome__done">
          <Tally done={5} total={5} height={64} />
          <h1 className="welcome__title" ref={titleRef} tabIndex={-1}>
            {t('welcome.done.title', { name: name.trim() })}
          </h1>
          <p className="welcome__lead">{t('welcome.done.lead')}</p>
          <p className="welcome__note">{created > 0 ? t('welcome.done.habitsCreated', { count: created }) : t('welcome.done.noHabits')}</p>
          <button type="button" className="btn btn--primary btn--block" onClick={() => navigate('/', { replace: true })}>
            {t('welcome.done.cta')}
          </button>
        </div>
      </WelcomeFrame>
    )
  }

  const optional = step === 'country' || step === 'goals' || step === 'habits'

  return (
    <WelcomeFrame>
      <div className="welcome__top">
        {index > 0 ? (
          <button type="button" className="text-btn welcome__back" onClick={() => goTo(index - 1)} disabled={busy}>
            <ChevronLeftIcon size={18} /> {t('welcome.back')}
          </button>
        ) : (
          <span />
        )}
        <div
          className="welcome__progress"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={index + 1}
          aria-valuetext={t('welcome.progress', { step: index + 1, total: STEPS.length })}
        >
          <Tally done={index + 1} total={STEPS.length} height={26} />
          <span className="welcome__step">{t('welcome.progress', { step: index + 1, total: STEPS.length })}</span>
        </div>
      </div>

      <form className="welcome__form" noValidate onSubmit={next}>
        {step === 'language' && (
          <Question titleId={ids.title} titleRef={titleRef} title={t('welcome.language.title')} lead={t('welcome.language.lead')}>
            <LanguagePicker value={language} onChange={setLanguage} labelledBy={ids.title} />
          </Question>
        )}

        {step === 'name' && (
          <Question titleId={ids.title} titleRef={titleRef} title={t('welcome.name.title')} lead={t('welcome.name.lead')}>
            <div className="field">
              <label className="field__label" htmlFor={ids.name}>
                {t('welcome.name.label')} <RequiredMark />
              </label>
              <input
                id={ids.name}
                ref={nameInputRef}
                type="text"
                autoComplete="name"
                value={name}
                maxLength={50}
                aria-required="true"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? ids.nameError : undefined}
                onChange={(e) => {
                  setName(e.target.value)
                  if (nameError && e.target.value.trim()) setNameError(false)
                }}
              />
              {nameError && (
                <span id={ids.nameError} className="field__hint field__hint--error">
                  {t('welcome.name.errorEmpty')}
                </span>
              )}
            </div>
            <p className="hint">{t('welcome.requiredNote')}</p>
          </Question>
        )}

        {step === 'country' && (
          <Question titleId={ids.title} titleRef={titleRef} title={t('welcome.country.title')} lead={t('welcome.country.lead')}>
            <div className="field">
              <span className="field__label" id={ids.country}>
                {t('welcome.country.label')}
              </span>
              <CountryPicker value={country} onChange={setCountry} lang={language} labelledBy={ids.country} />
            </div>
            <div className="field">
              <label className="field__label" htmlFor={ids.timezone}>
                {t('welcome.country.timezoneLabel')} <RequiredMark />
              </label>
              <TimezoneSelect id={ids.timezone} value={timezone} onChange={setTimezone} />
              <span className="field__hint">{t('welcome.country.timezoneHint')}</span>
            </div>
          </Question>
        )}

        {step === 'goals' && (
          <Question titleId={ids.title} titleRef={titleRef} title={t('welcome.goals.title')} lead={t('welcome.goals.lead')}>
            <GoalPicker value={goals} onChange={setGoals} labelledBy={ids.title} />
          </Question>
        )}

        {step === 'habits' && (
          <Question titleId={ids.title} titleRef={titleRef} title={t('welcome.habits.title')} lead={t('welcome.habits.lead')}>
            {suggestions.length === 0 ? (
              <p className="hint">{t('welcome.habits.none')}</p>
            ) : (
              <>
                <div className="choice-list" role="group" aria-labelledby={ids.title}>
                  {suggestions.map((h) => {
                    const on = !unticked.has(h.id)
                    return (
                      <button
                        key={h.id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        className="choice"
                        onClick={() =>
                          setUnticked((prev) => {
                            const copy = new Set(prev)
                            if (on) copy.add(h.id)
                            else copy.delete(h.id)
                            return copy
                          })
                        }
                      >
                        <CheckBox shape="square" />
                        <span className="choice__text">
                          <span className="choice__label">{t(`welcome.starterHabits.${h.id}`)}</span>
                          <span className="choice__hint">{describeWeekdays(h.weekdays, l)}</span>
                        </span>
                        <DifficultyStrokes difficulty={h.difficulty} />
                      </button>
                    )
                  })}
                </div>
                <p className="hint" aria-live="polite">
                  {t('welcome.habits.count', { count: chosenHabits.length })}
                </p>
              </>
            )}
          </Question>
        )}

        {error && <ErrorNotice message={error} />}

        <div className="welcome__actions">
          {optional && (
            <button type="button" className="btn btn--secondary" onClick={skip} disabled={busy}>
              {t('welcome.skip')}
            </button>
          )}
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {step === 'habits' ? (busy ? t('welcome.finishing') : t('welcome.finish')) : t('welcome.next')}
          </button>
        </div>
      </form>
    </WelcomeFrame>
  )
}

function WelcomeFrame({ children }: { children: ReactNode }) {
  return (
    <div className="welcome">
      <div className="welcome__inner">
        <p className="wordmark welcome__brand" aria-hidden>
          <TallyMark size={24} />
          Streaks
        </p>
        {children}
      </div>
    </div>
  )
}

function Question({
  titleId,
  titleRef,
  title,
  lead,
  children,
}: {
  titleId: string
  titleRef: RefObject<HTMLHeadingElement | null>
  title: string
  lead: string
  children: ReactNode
}) {
  return (
    <>
      <header className="welcome__head">
        <h1 className="welcome__title" id={titleId} ref={titleRef} tabIndex={-1}>
          {title}
        </h1>
        <p className="welcome__lead">{lead}</p>
      </header>
      <div className="welcome__body">{children}</div>
    </>
  )
}
