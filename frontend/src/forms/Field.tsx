import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { AlertIcon } from '../components/icons'
import { useLocale } from '../i18n/LocaleProvider'

/** ARIA wiring a control needs to point at its error and hint. */
export interface ControlAria {
  'aria-invalid'?: true
  'aria-describedby'?: string
}

/**
 * Label, required mark, hint and inline error around one control.
 *
 * `children` is either the control itself (it receives aria-invalid / aria-describedby),
 * or a function that gets those props, for a control wrapped in extra markup.
 * `group` is for composite controls (day toggles, a picker): the wrapper becomes a
 * labelled group instead of a <label>.
 */
export function Field({
  id,
  label,
  required = false,
  optional = false,
  hint,
  error,
  group = false,
  children,
}: {
  id: string
  label: ReactNode
  required?: boolean
  optional?: boolean
  hint?: ReactNode
  error?: string
  group?: boolean
  children: ReactElement<ControlAria> | ((aria: ControlAria) => ReactNode)
}) {
  const { t } = useLocale()
  const labelId = `${id}-label`
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined
  const aria: ControlAria = { 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy }

  const labelContent = (
    <>
      {label}
      {required && (
        <span className="field__req" aria-hidden>
          *
        </span>
      )}
      {/* A native `required` attribute announces it on inputs; groups need it spelled out. */}
      {required && group && <span className="visually-hidden"> ({t('form.requiredLabel')})</span>}
      {optional && <span className="muted"> {t('common.optional')}</span>}
    </>
  )

  const control = group
    ? typeof children === 'function'
      ? children({})
      : children
    : typeof children === 'function'
      ? children(aria)
      : isValidElement(children)
        ? cloneElement(children, aria)
        : children

  const below = (
    <>
      {hint && (
        <span id={hintId} className="field__hint">
          {hint}
        </span>
      )}
      {errorId && <FieldError id={errorId} message={error} />}
    </>
  )

  if (group) {
    return (
      <div
        className={`field${error ? ' is-invalid' : ''}`}
        role="group"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
      >
        <span id={labelId} className="field__label">
          {labelContent}
        </span>
        {control}
        {below}
      </div>
    )
  }

  return (
    <div className={`field${error ? ' is-invalid' : ''}`}>
      <label id={labelId} htmlFor={id} className="field__label">
        {labelContent}
      </label>
      {control}
      {below}
    </div>
  )
}

/** The inline error line on its own, for a control laid out outside a <Field>. Point the control's aria-describedby at `id`. */
export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <span id={id} className="field__error">
      <AlertIcon size={14} />
      {message}
    </span>
  )
}

/** "* Required" key shown at the top of forms that mark fields. Screen readers get `required` from each control. */
export function RequiredLegend() {
  const { t } = useLocale()
  return (
    <p className="form__legend" aria-hidden>
      <span className="field__req">*</span> {t('form.requiredLegend')}
    </p>
  )
}
