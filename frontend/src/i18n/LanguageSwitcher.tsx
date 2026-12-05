import { isLanguage, LANGUAGES, languageEndonym } from './locale'
import { useLocale } from './LocaleProvider'

export function LanguageSwitcher() {
  const { language, setLanguage, t } = useLocale()
  return (
    <select
      className="auth__language"
      aria-label={t('auth.language')}
      value={language}
      onChange={(e) => {
        const next = e.currentTarget.value
        if (isLanguage(next) && next !== language) {
          // Auth pages switch the local preference before there is an account to update.
          void setLanguage(next).catch(() => {})
        }
      }}
    >
      {LANGUAGES.map((code) => (
        <option key={code} value={code} lang={code}>{languageEndonym(code)}</option>
      ))}
    </select>
  )
}
