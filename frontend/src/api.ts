// Typed client for the habit tracker API.
// Every request goes through `/api/...`; the Vite dev server strips the prefix
// and forwards to the backend (see vite.config.ts).

import type { Language } from './i18n/locale'

export type { Language } from './i18n/locale'

export type Difficulty = 'easy' | 'medium' | 'hard'

/** Local calendar date, formatted `YYYY-MM-DD`. */
export type ISODate = string

export interface Habit {
  id: number
  name: string
  /** 0 = Monday … 6 = Sunday */
  weekdays: number[]
  difficulty: Difficulty
  points: number
  archived: boolean
  created_at: string
  current_streak: number
  best_streak: number
}

export interface TodayHabit extends Habit {
  done_today: boolean
  done_yesterday: boolean
}

export interface Task {
  id: number
  name: string
  due_date: ISODate | null
  difficulty: Difficulty
  points: number
  done: boolean
  completed_at: string | null
  overdue: boolean
}

export interface Today {
  date: ISODate
  habits: TodayHabit[]
  tasks: Task[]
  total_points: number
  perfect_day: boolean
}

export interface Completion {
  habit_id: number
  completed_on: ISODate
}

export interface HabitCreate {
  name: string
  weekdays: number[]
  difficulty: Difficulty
}

export type HabitUpdate = Partial<HabitCreate> & { archived?: boolean }

export interface TaskCreate {
  name: string
  due_date?: ISODate | null
  difficulty: Difficulty
}

export type TaskUpdate = Partial<TaskCreate> & { done?: boolean }

export type TaskStatus = 'pending' | 'done' | 'all'

/** First day of the week, with Monday indexed as 0. */
export type WeekStart = 0 | 4 | 5 | 6

/** What the user wants the app for (fixed set, see backend schemas.GOALS). */
export type Goal =
  | 'health'
  | 'fitness'
  | 'productivity'
  | 'learning'
  | 'mindfulness'
  | 'finances'
  | 'relationships'
  | 'other'

export interface User {
  id: number
  email: string
  display_name: string
  username: string | null
  bio: string
  /** Path relative to the API root; pass it through `apiUrl()` before using it in <img>. */
  avatar_url: string | null
  timezone: string
  reminder_enabled: boolean
  /** `HH:MM:SS` */
  reminder_time: string
  week_starts_on: WeekStart
  /** ISO 3166-1 alpha-2 (e.g. "ES"), or null. */
  country: string | null
  /** null = follow the browser language. */
  language: Language | null
  goals: Goal[]
  /** False until the welcome flow (/welcome) is completed. */
  onboarded: boolean
  created_at: string
  /** False for accounts created with Google/Apple/Facebook that never set a password. */
  has_password: boolean
}

/** A social sign-in option configured on the server (`id` is google | apple | facebook | dev). */
export interface AuthProvider {
  id: string
  name: string
}

export interface ConnectedIdentity {
  provider: string
  provider_name: string
  email: string | null
  created_at: string
}

export interface ConnectedAccounts {
  has_password: boolean
  identities: ConnectedIdentity[]
}

export interface UserUpdate {
  display_name?: string
  username?: string | null
  bio?: string
  timezone?: string
  reminder_enabled?: boolean
  reminder_time?: string
  week_starts_on?: WeekStart
  country?: string | null
  language?: Language | null
  goals?: Goal[]
}

export interface OnboardingIn {
  display_name: string
  country: string | null
  language: Language
  timezone: string
  goals: Goal[]
  week_starts_on?: WeekStart
  starter_habits?: HabitCreate[]
}

export interface SessionInfo {
  id: number
  created_at: string
  last_seen_at: string
  user_agent: string
  current: boolean
}

export interface ActivityDay {
  date: ISODate
  count: number
}

export interface MonthlyHabitActivity {
  id: number
  name: string
  count: number
  points: number
  daily_points: { date: ISODate; points: number }[]
}

export interface MonthlyActivity {
  month: string
  first_month: string
  last_month: string
  habits: MonthlyHabitActivity[]
}

export interface Stats {
  total_points: number
  member_since: string
  habits_active: number
  habits_archived: number
  tasks_done: number
  total_completions: number
  best_streak_ever: { habit_name: string; length: number } | null
  perfect_days: number
  activity: ActivityDay[]
}

/** The backend answered, but with an error status. */
export class ApiError extends Error {
  readonly status: number
  /** The raw `detail` the backend sent (a string, or FastAPI's list of validation issues). */
  readonly detail: unknown

  constructor(status: number, message: string, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

/** The backend could not be reached at all (down, proxy failure, offline). */
export class NetworkError extends Error {
  constructor(message = 'Cannot reach the server.') {
    super(message)
    this.name = 'NetworkError'
  }
}

type ConnectivityListener = (online: boolean) => void
const listeners = new Set<ConnectivityListener>()

/** Subscribe to "backend reachable / unreachable" changes. Returns an unsubscribe function. */
export function onConnectivityChange(listener: ConnectivityListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function emitConnectivity(online: boolean): void {
  listeners.forEach((l) => l(online))
}

const unauthorizedListeners = new Set<() => void>()

/**
 * Subscribe to "the session is gone" (any 401 outside the auth endpoints).
 * The auth context uses it to drop the user, which sends the app to /login.
 */
export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener)
  return () => {
    unauthorizedListeners.delete(listener)
  }
}

/** Turn an API path (e.g. a user's `avatar_url`) into a URL the browser can load. */
export function apiUrl(path: string): string {
  return `/api${path}`
}

interface ValidationIssue {
  loc?: (string | number)[]
  msg?: string
}

function describeDetail(detail: unknown): string | null {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const parts = (detail as ValidationIssue[])
      .map((issue) => {
        const field = issue.loc?.filter((p) => p !== 'body').join('.')
        return field ? `${field}: ${issue.msg ?? 'invalid'}` : (issue.msg ?? null)
      })
      .filter((p): p is string => Boolean(p))
    return parts.length > 0 ? parts.join('; ') : null
  }
  return null
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  const isForm = body instanceof FormData
  try {
    res = await fetch(apiUrl(path), {
      method,
      // The session is an HttpOnly cookie; same-origin through the dev proxy.
      credentials: 'same-origin',
      headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    })
  } catch {
    emitConnectivity(false)
    throw new NetworkError()
  }

  const isJson = res.headers.get('content-type')?.includes('application/json') ?? false

  // The dev proxy answers 5xx with a non-JSON body when the backend is down.
  if (!isJson && (res.status === 502 || res.status === 503 || res.status === 504 || res.status === 500)) {
    emitConnectivity(false)
    throw new NetworkError()
  }
  emitConnectivity(true)

  if (res.status === 204) return undefined as T

  const data: unknown = isJson ? await res.json().catch(() => null) : null

  if (res.status === 401 && !path.startsWith('/auth/')) {
    unauthorizedListeners.forEach((l) => l())
  }

  if (!res.ok) {
    const rawDetail = data && typeof data === 'object' && 'detail' in data ? (data as { detail: unknown }).detail : undefined
    const detail = rawDetail === undefined ? null : describeDetail(rawDetail)
    throw new ApiError(res.status, detail ?? `Request failed (${res.status})`, rawDetail)
  }
  return data as T
}

function qs(params: Record<string, string | boolean | undefined>): string {
  const search = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) search.set(k, String(v))
  }
  const s = search.toString()
  return s ? `?${s}` : ''
}

export const api = {
  health: () => request<{ status: string }>('GET', '/health'),

  // Habits
  listHabits: (includeArchived = false) =>
    request<Habit[]>('GET', `/habits${qs({ include_archived: includeArchived })}`),
  createHabit: (data: HabitCreate) => request<Habit>('POST', '/habits', data),
  updateHabit: (id: number, data: HabitUpdate) => request<Habit>('PATCH', `/habits/${id}`, data),
  archiveHabit: (id: number) => request<void>('DELETE', `/habits/${id}`),

  // Completions
  completeHabit: (id: number, date: ISODate) =>
    request<Completion>('POST', `/habits/${id}/completions`, { date }),
  uncompleteHabit: (id: number, date: ISODate) =>
    request<void>('DELETE', `/habits/${id}/completions/${date}`),

  // Tasks
  listTasks: (status: TaskStatus = 'pending') => request<Task[]>('GET', `/tasks${qs({ status })}`),
  createTask: (data: TaskCreate) => request<Task>('POST', '/tasks', data),
  updateTask: (id: number, data: TaskUpdate) => request<Task>('PATCH', `/tasks/${id}`, data),
  deleteTask: (id: number) => request<void>('DELETE', `/tasks/${id}`),

  // Today
  today: (date: ISODate) => request<Today>('GET', `/today${qs({ date })}`),

  // Auth
  register: (data: { email: string; password: string }) =>
    request<User>('POST', '/auth/register', data),
  login: (data: { email: string; password: string }) => request<User>('POST', '/auth/login', data),
  logout: () => request<void>('POST', '/auth/logout'),
  providers: () => request<AuthProvider[]>('GET', '/auth/providers'),

  // Account
  me: () => request<User>('GET', '/me'),
  updateMe: (data: UserUpdate) => request<User>('PATCH', '/me', data),
  completeOnboarding: (data: OnboardingIn) => request<User>('POST', '/me/onboarding', data),
  uploadAvatar: (image: Blob, filename: string) => {
    const form = new FormData()
    form.append('file', image, filename)
    return request<User>('PUT', '/me/avatar', form)
  },
  removeAvatar: () => request<User>('DELETE', '/me/avatar'),
  changeEmail: (new_email: string, current_password: string) =>
    request<User>('POST', '/me/email', { new_email, current_password }),
  changePassword: (current_password: string, new_password: string) =>
    request<void>('POST', '/me/password', { current_password, new_password }),
  sessions: () => request<SessionInfo[]>('GET', '/me/sessions'),
  revokeSession: (id: number) => request<void>('DELETE', `/me/sessions/${id}`),
  revokeOtherSessions: () => request<void>('POST', '/me/sessions/revoke-others'),
  stats: () => request<Stats>('GET', '/me/stats'),
  monthlyActivity: (month?: string) =>
    request<MonthlyActivity>('GET', `/me/activity/monthly${qs({ month })}`),
  exportData: () => request<unknown>('GET', '/me/export'),
  /** Accounts without a password confirm with their email instead. */
  deleteAccount: (confirm: { password: string } | { email: string }) => request<void>('DELETE', '/me', confirm),

  // Connected accounts (social sign-in)
  connectedAccounts: () => request<ConnectedAccounts>('GET', '/me/identities'),
  /** Starts linking; send the browser to the returned URL. */
  linkProvider: (provider: string) =>
    request<{ authorization_url: string }>('POST', `/me/identities/${encodeURIComponent(provider)}`),
  unlinkProvider: (provider: string) => request<void>('DELETE', `/me/identities/${encodeURIComponent(provider)}`),
}

/** Full-page navigation that starts a social sign-in (the server redirects to the provider). */
export function socialLoginUrl(provider: string, next: string): string {
  return apiUrl(`/auth/oauth/${encodeURIComponent(provider)}/start?next=${encodeURIComponent(next)}`)
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return 'Something went wrong.'
}
