import { useEffect, useState } from 'react'
import { api, socialLoginUrl, type AuthProvider } from '../api'

/* Brand marks, drawn from each provider's official logo. Colours follow the brand
   guidelines (Google "G" full colour, Apple and Facebook marks in the button's text
   colour), so they are not themed like the app's own icons. */

function GoogleLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

function AppleLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
      <path
        fill="currentColor"
        d="M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.94 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C4 18.38 2.96 15.57 2.96 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.38 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.95 4.45z"
      />
    </svg>
  )
}

function FacebookLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
      <path
        fill="currentColor"
        d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07C0 18.1 4.39 23.09 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.7 4.53-4.7 1.31 0 2.69.24 2.69.24v2.97h-1.52c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.09 24 18.1 24 12.07z"
      />
    </svg>
  )
}

/** A neutral key glyph for the local dev provider (not a brand). */
function DevLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2 20 3M17 6l3 3M14.5 8.5l2 2" />
    </svg>
  )
}

export function ProviderLogo({ provider, size }: { provider: string; size?: number }) {
  switch (provider) {
    case 'google':
      return <GoogleLogo size={size} />
    case 'apple':
      return <AppleLogo size={size} />
    case 'facebook':
      return <FacebookLogo size={size} />
    default:
      return <DevLogo size={size} />
  }
}

/** The social sign-in options the server has configured ([] while loading or on error). */
export function useProviders(): AuthProvider[] {
  const [providers, setProviders] = useState<AuthProvider[]>([])
  useEffect(() => {
    let alive = true
    api
      .providers()
      .then((list) => {
        if (alive) setProviders(list)
      })
      .catch(() => {
        /* no social buttons: the email form still works */
      })
    return () => {
      alive = false
    }
  }, [])
  return providers
}

/** Human message for `?error=<code>` after a provider redirect. */
export function socialErrorMessage(code: string, providerName: string): string {
  switch (code) {
    case 'access_denied':
      return `${providerName} sign-in was cancelled.`
    case 'invalid_state':
      return 'That sign-in took too long or was started in another tab. Please try again.'
    case 'email_in_use':
      return `There’s already an account with your ${providerName} email. Log in with your password, then connect ${providerName} in Settings.`
    case 'email_missing':
      return `${providerName} didn’t share an email address with us. Allow access to your email and try again.`
    case 'identity_in_use':
      return `That ${providerName} account is already connected to another user.`
    case 'provider_already_linked':
      return `Your account is already connected to a different ${providerName} account. Use that one, or your password.`
    case 'not_configured':
      return `${providerName} sign-in isn’t available right now.`
    default:
      return `We couldn’t sign you in with ${providerName}. Please try again.`
  }
}

export function providerName(id: string): string {
  return { google: 'Google', apple: 'Apple', facebook: 'Facebook', dev: 'Dev provider' }[id] ?? id
}

/** "Continue with …" buttons, following each provider's button guidelines. */
export function SocialButtons({ providers, next }: { providers: AuthProvider[]; next: string }) {
  if (providers.length === 0) return null
  return (
    <>
      <div className="social-buttons">
        {providers.map((p) => (
          <a key={p.id} className={`social-btn social-btn--${p.id}`} href={socialLoginUrl(p.id, next)}>
            <span className="social-btn__logo">
              <ProviderLogo provider={p.id} size={p.id === 'apple' ? 20 : 18} />
            </span>
            <span className="social-btn__label">Continue with {p.name}</span>
            {p.id === 'dev' && <span className="tag">local only</span>}
          </a>
        ))}
      </div>
      <div className="or-divider" role="separator">
        <span>or</span>
      </div>
    </>
  )
}
