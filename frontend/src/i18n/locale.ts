import type { WeekStart } from '../api'
// Pure locale resolution: which language, which region, which formatting locale
// and which first day of the week. No React, so it is easy to test and reuse.

import { de } from './messages/de.ts'
import { en, type Catalog } from './messages/en.ts'
import { es } from './messages/es.ts'
import { fr } from './messages/fr.ts'
import { it } from './messages/it.ts'
import { nl } from './messages/nl.ts'
import { pl } from './messages/pl.ts'
import { pt } from './messages/pt.ts'

/** Add a language: create messages/<code>.ts typed as `Catalog`, then list it here. */
export const CATALOGS = { en, es, de, fr, it, nl, pl, pt } satisfies Record<string, Catalog>

export type Language = keyof typeof CATALOGS
export const LANGUAGES = Object.keys(CATALOGS) as Language[]
export const DEFAULT_LANGUAGE: Language = 'en'

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(CATALOGS, value)
}

export function languageEndonym(language: Language): string {
  return CATALOGS[language]['meta.languageName']
}

/** ISO 3166-1 alpha-2, upper case ("ES", "US"), or null when it isn't one. */
export function normalizeCountry(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : null
}

function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return []
  return navigator.languages?.length ? navigator.languages : [navigator.language]
}

/** The first browser language the app has a catalog for. */
export function detectLanguage(preferred: readonly string[] = browserLanguages()): Language {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0]
    if (isLanguage(base)) return base
  }
  return DEFAULT_LANGUAGE
}

/** The first region found in the browser languages ("es-MX" → "MX"), if any. */
export function detectRegion(preferred: readonly string[] = browserLanguages()): string | null {
  for (const tag of preferred) {
    try {
      const region = new Intl.Locale(tag).region
      if (region && /^[A-Z]{2}$/.test(region)) return region
    } catch {
      /* not a valid tag: skip it */
    }
  }
  return null
}

/** BCP 47 tag used for every Intl formatter: language + country ("es-MX", "en-GB"). */
export function localeTag(language: Language, region: string | null): string {
  if (!region) return language
  const tag = `${language}-${region}`
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? language
  } catch {
    return language
  }
}

// Fallback for browsers without Intl.Locale week info (Firefox < 130 at the time of writing).
// Source: CLDR weekData. Everything not listed starts on Monday.
const SUNDAY_FIRST = new Set(
  'AG AS BD BR BS BT BW BZ CA CN CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW'.split(
    ' ',
  ),
)
const SATURDAY_FIRST = new Set('AE AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY'.split(' '))

interface WeekInfo {
  firstDay: number
}
type LocaleWithWeekInfo = Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo }

/**
 * First day of the week for a region, using the API's weekday convention
 * (0 = Monday … 6 = Sunday).
 */
export function regionWeekStart(region: string | null, language: Language = DEFAULT_LANGUAGE): WeekStart {
  if (!region) return 0
  try {
    const loc = new Intl.Locale(`${language}-${region}`) as LocaleWithWeekInfo
    const info = loc.getWeekInfo?.() ?? loc.weekInfo
    // Intl uses 1 = Monday … 7 = Sunday.
    if (info?.firstDay === 1) return 0
    if (info?.firstDay === 5) return 4
    if (info?.firstDay === 6) return 5
    if (info?.firstDay === 7) return 6
  } catch {
    /* fall through to the table */
  }
  if (region === 'MV') return 4
  if (SUNDAY_FIRST.has(region)) return 6
  if (SATURDAY_FIRST.has(region)) return 5
  return 0
}


/** Use the country's usual formatting conventions independently of the UI language. */
export function regionalFormatLocale(locale: string): string {
  const { region } = new Intl.Locale(locale)
  return region ? new Intl.Locale(`und-${region}`).maximize().baseName : locale
}
