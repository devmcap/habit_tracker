// Small, composable checks used by the forms' `validate` functions.
// Each returns an error message, or null when the value is fine.

import { fieldErrors, type ValidationMessage } from './messages'

/** Same light syntax check as the backend: something@something.tld, no spaces. */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const USERNAME_RE = /^[A-Za-z0-9_]{3,30}$/

export const MIN_PASSWORD = 12

export function isBlank(value: string): boolean {
  return value.trim().length === 0
}

/** Required + valid email. */
export function checkEmail(value: string): ValidationMessage | null {
  if (isBlank(value)) return fieldErrors.emailRequired
  if (!EMAIL_RE.test(value.trim())) return fieldErrors.emailInvalid
  return null
}

/** Required + long enough, for a password being chosen (not one being typed to log in). */
export function checkNewPassword(value: string, requiredMessage: ValidationMessage = fieldErrors.passwordRequired): ValidationMessage | null {
  if (value.length === 0) return requiredMessage
  // Count Unicode code points to match the backend's string length check.
  if ([...value].length < MIN_PASSWORD) return fieldErrors.passwordTooShort
  return null
}

/** Optional handle: empty is fine, otherwise 3–30 letters, numbers or underscores. */
export function checkUsername(value: string): ValidationMessage | null {
  const handle = value.trim().replace(/^@/, '')
  if (handle === '') return null
  return USERNAME_RE.test(handle) ? null : fieldErrors.usernameInvalid
}

/** Drop the keys whose check passed, so `Object.keys(errors)` lists only real problems. */
export function compact<K extends string>(errors: Partial<Record<K, ValidationMessage | null | undefined>>): Partial<Record<K, ValidationMessage>> {
  const out: Partial<Record<K, ValidationMessage>> = {}
  for (const key of Object.keys(errors) as K[]) {
    const message = errors[key]
    if (message) out[key] = message
  }
  return out
}
