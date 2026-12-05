import { CATALOGS, LANGUAGES, type Language } from './locale'
import { useLocale } from './LocaleProvider'

/**
 * One button per language, each labelled in its own language ("English", "Español"),
 * so people can find theirs whatever the current one is. Switches instantly.
 */
export function LanguageSwitcher({
  compact = false,
  onChanged,
  onError,
}: {
  compact?: boolean
  onChanged?: (language: Language) => void
  onError?: (err: unknown) => void
}) {
  const { language, setLanguage, t } = useLocale()
  return (
    <div
      className={`segmented${compact ? ' segmented--compact' : ''}`}
      role="radiogroup"
      aria-label={t(compact ? 'auth.language' : 'settings.language')}
    >
      {LANGUAGES.map((code) => (
        <button
          key={code}
          type="button"
          role="radio"
          lang={code}
          aria-checked={language === code}
          className={`segmented__opt${language === code ? ' is-active' : ''}`}
          onClick={() => {
            if (code === language) return
            setLanguage(code).then(
              () => onChanged?.(code),
              (err: unknown) => onError?.(err),
            )
          }}
        >
          {CATALOGS[code]['meta.languageName']}
        </button>
      ))}
    </div>
  )
}
