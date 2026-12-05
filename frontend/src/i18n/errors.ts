// Turn errors into messages in the user's language. The backend answers in English;
// the details we know are mapped to catalog keys, the rest get a generic message.

import { ApiError, NetworkError } from '../api'
import { ImageError } from '../image'
import type { MessageKey } from './messages/en'

const API_DETAILS: Record<string, MessageKey> = {
  'Not authenticated': 'errors.sessionExpired',
  'Incorrect email or password': 'errors.badCredentials',
  'An account with this email already exists': 'errors.emailTaken',
  'Current password is incorrect': 'errors.wrongPassword',
  'That username is taken': 'errors.usernameTaken',
  'Image is too large (max 2 MB)': 'errors.imageTooLarge',
  'Use a PNG, JPEG or WebP image': 'errors.imageType',
  'Habit not found': 'errors.notFound',
  'Task not found': 'errors.notFound',
  'Session not found': 'errors.notFound',
  'Not found': 'errors.notFound',
  'Completions are only allowed for today or yesterday': 'errors.completionWindow',
  'Habit already completed on that date': 'errors.alreadyCompleted',
}

export function errorKey(err: unknown): MessageKey | null {
  if (err instanceof NetworkError) return 'errors.network'
  if (err instanceof ImageError) return err.key
  if (err instanceof ApiError) {
    const known = API_DETAILS[err.message]
    if (known) return known
    if (err.status === 422) return 'errors.validation'
    if (err.status === 404) return 'errors.notFound'
    if (err.status === 401) return 'errors.sessionExpired'
  }
  return null
}

/**
 * Message for an error: translated when known; otherwise the server's own text
 * in English, or a generic message in any other language.
 */
export function describeError(err: unknown, t: (key: MessageKey) => string, language: string): string {
  const key = errorKey(err)
  if (key) return t(key)
  if (language === 'en' && err instanceof ApiError && err.message) return err.message
  return t('errors.generic')
}
