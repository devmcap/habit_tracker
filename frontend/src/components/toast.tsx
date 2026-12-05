import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocale } from '../i18n/LocaleProvider'
import { AlertIcon, CheckIcon, CloseIcon } from './icons'

export interface ToastOptions {
  message: string
  kind?: 'success' | 'error' | 'info'
  action?: { label: string; onClick: () => void }
  durationMs?: number
}

interface ToastState extends ToastOptions {
  id: number
}

const ToastContext = createContext<(opts: ToastOptions) => void>(() => {})

export function useToast(): (opts: ToastOptions) => void {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale()
  const [toast, setToast] = useState<ToastState | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const nextId = useRef(1)

  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current)
    setToast(null)
  }, [])

  const show = useCallback((opts: ToastOptions) => {
    window.clearTimeout(timer.current)
    const id = nextId.current++
    setToast({ ...opts, id })
    timer.current = window.setTimeout(
      () => setToast((t) => (t?.id === id ? null : t)),
      opts.durationMs ?? (opts.action ? 5000 : 3200),
    )
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className={`toast toast--${toast.kind ?? 'info'}`}>
            {toast.kind === 'error' ? <AlertIcon size={18} className="toast__icon" /> : toast.kind === 'success' ? <CheckIcon size={16} className="toast__icon" /> : null}
            <span className="toast__msg">{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className="toast__action"
                onClick={() => {
                  toast.action?.onClick()
                  dismiss()
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button type="button" className="toast__close" aria-label={t('common.dismiss')} onClick={dismiss}>
              <CloseIcon size={16} />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}
