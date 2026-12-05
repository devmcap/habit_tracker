// Form state + validation without the browser's native bubbles.
//
// - Validate the whole form on submit; focus the first invalid field.
// - A field is checked on blur once the person has typed in it (or tried to submit).
// - A field already showing an error re-checks as they type, so it clears the moment it's fixed.
// - Server-side errors (FastAPI 422 lists, 409 conflicts, ...) are mapped onto fields when possible.

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent } from 'react'
import { ApiError } from '../api'
import { useLocale } from '../i18n/LocaleProvider'
import { fieldErrors, type ValidationMessage } from './messages'
import { compact } from './rules'

export type FieldErrors<V> = Partial<Record<keyof V & string, ValidationMessage>>

type StringKeys<V> = { [K in keyof V & string]: V[K] extends string ? K : never }[keyof V & string]

/** How to read an API error for this form. */
export interface ServerErrorMap<V> {
  /** API body field -> form field, when the names differ (e.g. `new_email` -> `email`). */
  fields?: Partial<Record<string, keyof V & string>>
  /** Status code -> [field, message] to show under a field, or a message for the whole form. */
  status?: Partial<Record<number, readonly [keyof V & string, ValidationMessage] | ValidationMessage>>
}

interface ValidationIssue {
  loc?: (string | number)[]
  type?: string
  ctx?: { min_length?: number; max_length?: number }
}

/** Our own wording for a pydantic issue; the server's text only as a last resort. */
function describeIssue(issue: ValidationIssue): ValidationMessage {
  const min = issue.ctx?.min_length
  const max = issue.ctx?.max_length
  switch (issue.type) {
    case 'missing':
      return fieldErrors.required
    case 'string_too_short':
    case 'too_short':
      return min && min > 1 ? fieldErrors.tooShort(min) : fieldErrors.required
    case 'string_too_long':
    case 'too_long':
      return max ? fieldErrors.tooLong(max) : fieldErrors.invalid
    default:
      return fieldErrors.invalid
  }
}

export function mapServerError<V>(
  err: unknown,
  values: V,
  map: ServerErrorMap<V> = {},
): { fields: FieldErrors<V>; message?: ValidationMessage; error?: unknown } {
  const fields: FieldErrors<V> = {}
  if (err instanceof ApiError) {
    const byStatus = map.status?.[err.status]
    if (byStatus && typeof byStatus === 'object' && !('key' in byStatus)) {
      fields[byStatus[0]] = byStatus[1]
      return { fields }
    }
    if (byStatus) return { fields, message: byStatus }
    if (err.status === 422 && Array.isArray(err.detail)) {
      let unmatched = false
      for (const issue of err.detail as ValidationIssue[]) {
        const apiField = [...(issue.loc ?? [])].reverse().find((p): p is string => typeof p === 'string' && p !== 'body')
        const field =
          (apiField && map.fields?.[apiField]) ??
          (apiField && typeof values === 'object' && values !== null && apiField in values
            ? (apiField as keyof V & string)
            : undefined)
        if (field && !fields[field]) fields[field] = describeIssue(issue)
        else if (!field) unmatched = true
      }
      if (Object.keys(fields).length > 0) return { fields, error: unmatched ? err : undefined }
    }
  }
  return { fields, error: err }
}

function focusFirstInvalid(form: HTMLFormElement | null) {
  const el = form?.querySelector<HTMLElement>('[aria-invalid="true"]')
  if (!el) return
  const target = el.matches('input, select, textarea, button')
    ? el
    : el.querySelector<HTMLElement>('input, select, textarea, button')
  target?.focus()
}

export function useForm<V extends Record<string, unknown>>({
  initial,
  validate,
}: {
  initial: V
  validate: (values: V) => Partial<Record<keyof V & string, ValidationMessage | null | undefined>>
}) {
  const { t, errorMessage } = useLocale()
  const translate = (message: ValidationMessage) => typeof message === 'string' ? t(message) : t(message.key, message.values)
  const formId = useId()
  const [values, setValues] = useState<V>(initial)
  const [errors, setErrors] = useState<FieldErrors<V>>({})
  const [formError, setFormError] = useState<Omit<ReturnType<typeof mapServerError<V>>, 'fields'> | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const valuesRef = useRef(values)
  const touched = useRef(new Set<string>())
  const attempted = useRef(false)
  const formEl = useRef<HTMLFormElement | null>(null)
  const pendingFocus = useRef(false)
  const blurHeld = useRef(false)

  // After errors render, move focus to the first field that has one.
  useEffect(() => {
    if (!pendingFocus.current) return
    pendingFocus.current = false
    focusFirstInvalid(formEl.current)
  }, [errors])

  const check = (v: V) => compact(validate(v)) as FieldErrors<V>

  const setValue = <K extends keyof V & string>(name: K, value: V[K]) => {
    const next = { ...valuesRef.current, [name]: value }
    valuesRef.current = next
    setValues(next)
    touched.current.add(name)
    // Re-check only the fields already showing an error (they may depend on each other,
    // like a password and its confirmation), so nothing new pops up mid-typing.
    setErrors((prev) => {
      const shown = Object.keys(prev) as (keyof V & string)[]
      if (shown.length === 0) return prev
      const fresh = check(next)
      const out: FieldErrors<V> = {}
      for (const key of shown) if (fresh[key]) out[key] = fresh[key]
      return out
    })
  }

  /**
   * Put on the <form> as onPointerDownCapture. Pressing a button blurs the field first; showing
   * its error then would push the button down before the click lands, so the click would miss.
   * The button's own action (submit validates everything) takes care of it instead.
   */
  const holdBlur = (e: PointerEvent<HTMLFormElement>) => {
    blurHeld.current = e.target instanceof Element && e.target.closest('button') !== null
  }

  const blur = (name: keyof V & string) => {
    if (blurHeld.current) {
      blurHeld.current = false
      return
    }
    if (!touched.current.has(name) && !attempted.current) return
    const message = check(valuesRef.current)[name]
    setErrors((prev) => {
      if (prev[name] === message) return prev
      const out = { ...prev }
      if (message) out[name] = message
      else delete out[name]
      return out
    })
  }

  const id = (name: keyof V & string) => `${formId}-${name}`

  /** Props for a text-like control bound to a string field. */
  const input = <K extends StringKeys<V>>(name: K) => ({
    id: id(name),
    name,
    value: values[name] as string,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setValue(name, e.target.value as V[K]),
    onBlur: () => blur(name),
  })

  /** Show server-side problems under their fields (or above the button when they don't belong to one). */
  const fail = (err: unknown, map?: ServerErrorMap<V>) => {
    const mapped = mapServerError(err, valuesRef.current, map)
    setFormError({ message: mapped.message, error: mapped.error })
    if (Object.keys(mapped.fields).length > 0) {
      pendingFocus.current = true
      setErrors((prev) => ({ ...prev, ...mapped.fields }))
    }
  }

  const handleSubmit =
    (onValid: (values: V) => Promise<void> | void, serverErrors?: ServerErrorMap<V>) =>
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      formEl.current = e.currentTarget
      if (submitting) return
      attempted.current = true
      setFormError(null)
      const found = check(valuesRef.current)
      setErrors(found)
      if (Object.keys(found).length > 0) {
        pendingFocus.current = true
        return
      }
      setSubmitting(true)
      try {
        await onValid(valuesRef.current)
      } catch (err) {
        fail(err, serverErrors)
      } finally {
        setSubmitting(false)
      }
    }

  /** Back to a clean slate, e.g. after a successful password change. */
  const reset = (next: V = initial) => {
    valuesRef.current = next
    setValues(next)
    setErrors({})
    setFormError(null)
    touched.current.clear()
    attempted.current = false
  }

  const translatedErrors: Partial<Record<keyof V & string, string>> = {}
  for (const key of Object.keys(errors) as (keyof V & string)[]) {
    const message = errors[key]
    if (message) translatedErrors[key] = translate(message)
  }
  const translatedFormError = formError?.message
    ? translate(formError.message)
    : formError?.error !== undefined ? errorMessage(formError.error) : null

  return { values, errors: translatedErrors, formError: translatedFormError, submitting, setValue, blur, holdBlur, id, input, handleSubmit, fail, reset }
}
