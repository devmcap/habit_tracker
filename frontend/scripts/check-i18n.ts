// Checks every catalog against English for keys, ICU signatures and tags.
// Run with `npm run check:i18n`.

import { messageSignature, messageTags } from '../src/i18n/format.ts'
import { CATALOGS, detectLanguage } from '../src/i18n/locale.ts'

const { en, ...catalogs }: Record<string, Record<string, string>> = CATALOGS
const reference: Record<string, string> = en
const problems: string[] = []

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x))
const show = (s: Set<string>) => `[${[...s].sort().join(', ')}]`

function inspect(lang: string, key: string, message: string) {
  try {
    return { signature: messageSignature(message), tags: messageTags(message) }
  } catch (err) {
    problems.push(`${lang}: "${key}" does not parse: ${(err as Error).message}`)
    return null
  }
}

for (const [key, message] of Object.entries(reference)) inspect('en', key, message)

for (const [lang, catalog] of Object.entries(catalogs)) {
  if (detectLanguage(['ja-JP', `${lang}-US`, 'en-US']) !== lang) {
    problems.push(`${lang}: browser detection did not choose the first supported language`)
  }
  for (const key of Object.keys(reference)) {
    if (!(key in catalog)) problems.push(`${lang}: missing key "${key}"`)
  }
  for (const [key, message] of Object.entries(catalog)) {
    const source = reference[key]
    if (source === undefined) {
      problems.push(`${lang}: extra key "${key}" (not in en)`)
      continue
    }
    if (!message.trim()) problems.push(`${lang}: "${key}" is empty`)
    const a = inspect('en', key, source)
    const b = inspect(lang, key, message)
    if (!a || !b) continue
    if (!sameSet(a.signature, b.signature)) {
      problems.push(`${lang}: "${key}" uses ${show(b.signature)}, en uses ${show(a.signature)}`)
    }
    if (!sameSet(a.tags, b.tags)) problems.push(`${lang}: "${key}" tags ${show(b.tags)}, en tags ${show(a.tags)}`)
  }
}

if (detectLanguage(['ja-JP', 'constructor']) !== 'en') problems.push('Unsupported browser languages must fall back to en')

if (problems.length > 0) {
  console.error(`i18n check failed (${problems.length}):\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`i18n check passed: ${Object.keys(reference).length} keys in en, ${Object.keys(catalogs).join(', ')} match.`)
