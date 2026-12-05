import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { api, ApiError, onUnauthorized, type User } from './api'

type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'unreachable' }
  | { status: 'authenticated'; user: User }

interface AuthContextValue {
  state: AuthState
  /** The logged-in user, or null. */
  user: User | null
  /** Store a user returned by the API (after login, register or a profile update). */
  setUser: (user: User) => void
  /** Reload GET /me. */
  refresh: () => Promise<void>
  /** End the session on the server and forget the user. */
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  const refresh = useCallback(async () => {
    try {
      setState({ status: 'authenticated', user: await api.me() })
    } catch (err) {
      setState(err instanceof ApiError && err.status === 401 ? { status: 'anonymous' } : { status: 'unreachable' })
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Any 401 from the API means the session expired or was revoked elsewhere.
  useEffect(() => onUnauthorized(() => setState({ status: 'anonymous' })), [])

  const setUser = useCallback((user: User) => setState({ status: 'authenticated', user }), [])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setState({ status: 'anonymous' })
    }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ state, user: state.status === 'authenticated' ? state.user : null, setUser, refresh, logout }),
    [state, setUser, refresh, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** The logged-in user; only call it below <RequireAuth>. */
export function useMe(): User {
  const { user } = useAuth()
  if (!user) throw new Error('useMe used without a logged-in user')
  return user
}

/** Where to go back to after logging in (set by <RequireAuth>). */
export interface LoginRedirectState {
  from?: string
}

/** Render children only for logged-in users; others are sent to /login. */
export function RequireAuth({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const { state } = useAuth()
  const location = useLocation()
  if (state.status === 'anonymous') {
    const from = `${location.pathname}${location.search}${location.hash}`
    return <Navigate to="/login" replace state={{ from } satisfies LoginRedirectState} />
  }
  if (state.status !== 'authenticated') return fallback
  return children
}
