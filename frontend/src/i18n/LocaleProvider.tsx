import {
  createContext,
  createElement,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import { describeError } from './errors'
import { formatMessage, formatParts, numberFormat, type MessageValues } from './format'
import {
  CATALOGS,
  detectLanguage,
  detectRegion,
  isLanguage,
  localeTag,
  normalizeCountry,
  regionWeekStart,
  regionalFormatLocale,
  type Language,
} from './locale'
import type { MessageKey } from './messages/en'

export type { Language } from './locale'
export type { MessageKey } from './messages/en'

type Tags = Record<string, (children: ReactNode[]) => ReactNode>

export interface Localizer {
  /** UI language ("es"). */
  language: Language
  deviceLanguage: Language
  /** Country used for formats ("MX"), or null when unknown. */
  region: string | null
  /** Formatting locale: language + country ("es-MX"). */
  locale: string
  /** First day of the week for display (0 = Monday … 6 = Sunday): the user's setting, else the region's. */
  weekStartsOn: number
  t: (key: MessageKey, values?: MessageValues) => string
  /** Like `t`, but renders tags such as <b>…</b> (default: <strong>). */
  rich: (key: MessageKey, values?: MessageValues, tags?: Tags) => ReactNode
  number: (n: number) => string
  date: (d: Date, options: Intl.DateTimeFormatOptions) => string
  /** Weekday name for an API weekday index (0 = Monday). */
  weekday: (apiIndex: number, width: 'long' | 'short' | 'narrow') => string
  /** Upper-case the first letter, respecting the locale ("lunes" → "Lunes"). */
  capitalize: (s: string) => string
  /** A translated message for any error (API, network, image…). */
  errorMessage: (err: unknown) => string
  /** Switch the language right away; saved to the account when logged in. */
  setLanguage: (language: Language) => Promise<void>
  setWelcomeLocale: (choice: WelcomeLocale | null) => void
}

const STORAGE_KEY = 'streaks.locale'

interface StoredChoice {
  language?: Language
}

interface WelcomeLocale {
  language: Language
  country: string | null
}

function readStored(): StoredChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>
    return {
      language: isLanguage(raw.language) ? raw.language : undefined,
    }
  } catch {
    return {}
  }
}

function writeStored(choice: StoredChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice))
  } catch {
    /* private mode: the choice simply isn't remembered */
  }
}

const dateCache = new Map<string, Intl.DateTimeFormat>()

function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  let f = dateCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options)
    dateCache.set(key, f)
  }
  return f
}

const defaultTags: Tags = { b: (children) => createElement('strong', null, ...children) }

const LocaleContext = createContext<Localizer | null>(null)

/** Must sit inside <AuthProvider>: the logged-in user's language and country win. */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const { user, setUser } = useAuth()
  const [stored, setStored] = useState<StoredChoice>(readStored)
  const [welcomeLocale, setWelcomeLocale] = useState<WelcomeLocale | null>(null)

  // The welcome form previews its draft until the user completes it.
  const deviceLanguage = stored.language ?? detectLanguage()
  const language = welcomeLocale?.language ?? user?.language ?? deviceLanguage
  const region = (welcomeLocale ? welcomeLocale.country : normalizeCountry(user?.country)) ?? detectRegion()
  const locale = localeTag(language, region)
  const formatLocale = regionalFormatLocale(locale)
  const weekStartsOn = welcomeLocale ? regionWeekStart(region, language) : user?.week_starts_on ?? regionWeekStart(region, language)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const remember = useCallback((patch: StoredChoice) => {
    setStored((prev) => {
      const next = { ...prev, ...patch }
      writeStored(next)
      return next
    })
  }, [])

  const setLanguage = useCallback(
    async (next: Language) => {
      remember({ language: next })
      if (!user) return
      // Optimistic: the UI switches now; the server copy follows.
      setUser({ ...user, language: next })
      const saved = await api.updateMe({ language: next })
      setUser({ ...saved, language: saved.language ?? next })
    },
    [user, setUser, remember],
  )

  const value = useMemo<Localizer>(() => {
    const catalog = CATALOGS[language]
    const fallback = CATALOGS.en
    const message = (key: MessageKey): string => catalog[key] ?? fallback[key] ?? key
    const t = (key: MessageKey, values: MessageValues = {}) => formatMessage(message(key), values, locale)
    const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
    return {
      language,
      deviceLanguage,
      region,
      locale,
      weekStartsOn,
      t,
      rich: (key, values = {}, tags = defaultTags) =>
        createElement(Fragment, null, ...formatParts<ReactNode>(message(key), values, locale, tags)),
      number: (n) => numberFormat(formatLocale).format(n),
      date: (d, options) => dateFormat(options.dateStyle === 'short' ? formatLocale : locale, options).format(d),
      // 2024-01-01 was a Monday, so day 1 + index is the matching weekday.
      weekday: (apiIndex, width) => dateFormat(locale, { weekday: width }).format(new Date(2024, 0, 1 + apiIndex)),
      capitalize,
      errorMessage: (err) => describeError(err, t, language),
      setLanguage,
      setWelcomeLocale,
    }
  }, [language, deviceLanguage, region, locale, formatLocale, weekStartsOn, setLanguage])

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useLocale(): Localizer {
  const ctx = useContext(LocaleContext)
  if (!ctx) throw new Error('useLocale must be used inside <LocaleProvider>')
  return ctx
}

/** Set the tab title to "<page> · Streaks" in the current language. */
export function useDocumentTitle(page: MessageKey | null): void {
  const { t } = useLocale()
  const title = page ? t('app.pageTitle', { page: t(page) }) : t('app.name')
  useEffect(() => {
    document.title = title
  }, [title])
}
