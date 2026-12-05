import type { MessageKey } from '../i18n/LocaleProvider'
import type { MessageValues } from '../i18n/format'

export type ValidationMessage = MessageKey | { key: MessageKey; values: MessageValues }

export const fieldErrors = {
  required: 'form.required',
  tooShort: (min: number): ValidationMessage => ({ key: 'form.tooShort', values: { min } }),
  tooLong: (max: number): ValidationMessage => ({ key: 'form.tooLong', values: { max } }),
  invalid: 'form.invalid',
  emailRequired: 'form.emailRequired',
  emailInvalid: 'form.emailInvalid',
  emailTaken: 'form.emailTaken',
  passwordRequired: 'form.passwordRequired',
  currentPasswordRequired: 'form.currentPasswordRequired',
  currentPasswordWrong: 'form.currentPasswordWrong',
  passwordTooShort: 'form.passwordTooShort',
  newPasswordRequired: 'form.newPasswordRequired',
  confirmPasswordRequired: 'form.confirmPasswordRequired',
  passwordsDontMatch: 'form.passwordsDontMatch',
  nameRequired: 'form.nameRequired',
  displayNameRequired: 'form.displayNameRequired',
  usernameInvalid: 'form.usernameInvalid',
  usernameTaken: 'form.usernameTaken',
  timezoneRequired: 'form.timezoneRequired',
  timezoneUnknown: 'form.timezoneUnknown',
  reminderTimeRequired: 'form.reminderTimeRequired',
  deletePasswordRequired: 'form.deletePasswordRequired',
  deleteEmailRequired: 'form.deleteEmailRequired',
  deleteEmailWrong: 'form.deleteEmailWrong',
  habitNameRequired: 'form.habitNameRequired',
  taskNameRequired: 'form.taskNameRequired',
  weekdaysRequired: 'form.weekdaysRequired',
} as const

export const formErrors = { badCredentials: 'auth.badCredentials' } as const
