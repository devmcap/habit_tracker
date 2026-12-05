// Data behind the welcome flow: countries, languages, goals and starter habits.

import type { Difficulty, Goal, Language } from '../api'
import type { MessageKey } from '../i18n/LocaleProvider'

type StarterHabitKey = Extract<MessageKey, `welcome.starterHabits.${string}`>
export type StarterHabitId = StarterHabitKey extends `welcome.starterHabits.${infer Id}` ? Id : never

/** ISO 3166-1 alpha-2 codes; same list as backend/app/countries.py (which validates them). */
export const COUNTRY_CODES: readonly string[] = `
AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ
BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ
DE DJ DK DM DO DZ
EC EE EG EH ER ES ET
FI FJ FK FM FO FR
GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY
HK HM HN HR HT HU
ID IE IL IM IN IO IQ IR IS IT
JE JM JO JP
KE KG KH KI KM KN KP KR KW KY KZ
LA LB LC LI LK LR LS LT LU LV LY
MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
NA NC NE NF NG NI NL NO NP NR NU NZ
OM
PA PE PF PG PH PK PL PM PN PR PS PT PW PY
QA
RE RO RS RU RW
SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ
TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ
UA UG UM US UY UZ
VA VC VE VG VI VN VU
WF WS
YE YT
ZA ZM ZW
`
  .trim()
  .split(/\s+/)

const COUNTRY_SET = new Set(COUNTRY_CODES)

export const LANGUAGES: readonly Language[] = ['es', 'en']

/** A language's name written in that same language ("Español", "English"). */
export function languageEndonym(lang: Language): string {
  try {
    const name = new Intl.DisplayNames([lang], { type: 'language' }).of(lang)
    if (name) return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1)
  } catch {
    /* fall through */
  }
  return lang === 'es' ? 'Español' : 'English'
}

/** First supported language in the browser preferences, else English. */
export function browserLanguage(): Language {
  for (const tag of navigator.languages ?? [navigator.language]) {
    const primary = tag.split('-')[0]?.toLowerCase()
    if (primary === 'es' || primary === 'en') return primary
  }
  return 'en'
}

/** Region of the first browser locale that names one (e.g. "es-ES" → "ES"), if it is a real country. */
export function browserCountry(): string | null {
  for (const tag of navigator.languages ?? [navigator.language]) {
    try {
      const region = new Intl.Locale(tag).region
      if (region && COUNTRY_SET.has(region)) return region
    } catch {
      /* invalid tag */
    }
  }
  return null
}

export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export function allTimezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Europe/Madrid']
  }
}

/** Country names localized to `lang`, sorted by that language's alphabet. */
export function countryNames(lang: string): { code: string; name: string }[] {
  let display: Intl.DisplayNames | null = null
  try {
    display = new Intl.DisplayNames([lang], { type: 'region' })
  } catch {
    /* old browser: show the codes */
  }
  const collator = new Intl.Collator(lang)
  return COUNTRY_CODES.map((code) => ({ code, name: display?.of(code) ?? code })).sort((a, b) =>
    collator.compare(a.name, b.name),
  )
}

/** Lowercase, accents removed, for forgiving search ("espana" finds "España"). */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
}

export const GOALS: readonly Goal[] = [
  'health',
  'fitness',
  'productivity',
  'learning',
  'mindfulness',
  'finances',
  'relationships',
  'other',
]

export interface StarterHabit {
  id: StarterHabitId
  /** 0 = Monday … 6 = Sunday */
  weekdays: number[]
  difficulty: Difficulty
}

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
const WEEKDAYS = [0, 1, 2, 3, 4]

/** Two ideas per goal, the gentler one first. */
const STARTER_HABITS: Record<Goal, StarterHabit[]> = {
  health: [
    { id: 'water', weekdays: EVERY_DAY, difficulty: 'easy' },
    { id: 'sleep', weekdays: EVERY_DAY, difficulty: 'medium' },
  ],
  fitness: [
    { id: 'walk', weekdays: EVERY_DAY, difficulty: 'easy' },
    { id: 'workout', weekdays: [0, 2, 4], difficulty: 'hard' },
  ],
  productivity: [
    { id: 'plan', weekdays: WEEKDAYS, difficulty: 'easy' },
    { id: 'deepWork', weekdays: WEEKDAYS, difficulty: 'medium' },
  ],
  learning: [
    { id: 'read', weekdays: EVERY_DAY, difficulty: 'medium' },
    { id: 'language', weekdays: WEEKDAYS, difficulty: 'medium' },
  ],
  mindfulness: [
    { id: 'meditate', weekdays: EVERY_DAY, difficulty: 'easy' },
    { id: 'journal', weekdays: EVERY_DAY, difficulty: 'easy' },
  ],
  finances: [
    { id: 'spending', weekdays: EVERY_DAY, difficulty: 'easy' },
    { id: 'budget', weekdays: [6], difficulty: 'medium' },
  ],
  relationships: [
    { id: 'message', weekdays: EVERY_DAY, difficulty: 'easy' },
    { id: 'call', weekdays: [5], difficulty: 'medium' },
  ],
  other: [],
}

/** Used when no goal (or only "other") was picked. */
const DEFAULT_GOALS: Goal[] = ['health', 'mindfulness', 'learning']

/**
 * 2–4 suggestions: the first idea of each chosen goal, then the second ones,
 * so several goals each get one habit before any goal gets two.
 */
export function suggestStarterHabits(goals: Goal[]): StarterHabit[] {
  const usable = goals.filter((g) => STARTER_HABITS[g].length > 0)
  const source = usable.length > 0 ? usable : DEFAULT_GOALS
  const picks: StarterHabit[] = []
  for (let round = 0; round < 2; round++) {
    for (const goal of source) {
      const habit = STARTER_HABITS[goal][round]
      if (habit && picks.length < 4) picks.push(habit)
    }
  }
  return picks
}
