// Every message a form can show about its fields, in one place so a
// translation pass only has to touch this file.

export const formText = {
  required: 'required',
  requiredLegend: 'Required',
  optional: '(optional)',
}

export const fieldErrors = {
  // Generic
  required: 'Fill this in',
  tooShort: (min: number) => `Use at least ${min} characters`,
  tooLong: (max: number) => `Keep it to ${max} characters or fewer`,
  invalid: 'That doesn’t look right',

  // Account
  emailRequired: 'Enter your email',
  emailInvalid: 'That email doesn’t look right',
  emailTaken: 'There’s already an account with this email',
  passwordRequired: 'Enter your password',
  currentPasswordRequired: 'Enter your current password',
  currentPasswordWrong: 'That password isn’t right',
  passwordTooShort: 'Password needs at least 8 characters',
  newPasswordRequired: 'Choose a new password',
  confirmPasswordRequired: 'Type the new password again',
  passwordsDontMatch: 'Passwords don’t match',
  nameRequired: 'Tell us what to call you',
  displayNameRequired: 'Enter a display name',
  usernameInvalid: 'Use 3–30 letters, numbers or underscores',
  usernameTaken: 'That username is taken',
  timezoneRequired: 'Pick a timezone',
  timezoneUnknown: 'Pick a timezone from the list',
  reminderTimeRequired: 'Pick a time for the reminder',
  deletePasswordRequired: 'Type your password to confirm',
  deleteEmailRequired: 'Type your account email to confirm',
  deleteEmailWrong: 'That isn’t your account email',

  // Habits and tasks
  habitNameRequired: 'Give the habit a name',
  taskNameRequired: 'Give the task a name',
  weekdaysRequired: 'Pick at least one day',
}

export const formErrors = {
  badCredentials: 'That email and password don’t match. Try again.',
}
