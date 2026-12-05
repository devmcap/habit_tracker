// Checks that every catalog matches the English one: same keys, same arguments,
// same tags, and that each message parses. Run with `npm run check:i18n`.

import { messageArguments, messageTags } from '../src/i18n/format.ts'
import { en } from '../src/i18n/messages/en.ts'
import { es } from '../src/i18n/messages/es.ts'

const catalogs: Record<string, Record<string, string>> = { es }
const reference: Record<string, string> = en
const problems: string[] = []

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x))
const show = (s: Set<string>) => `[${[...s].sort().join(', ')}]`

function inspect(lang: string, key: string, message: string) {
  try {
    return { args: messageArguments(message), tags: messageTags(message) }
  } catch (err) {
    problems.push(`${lang}: "${key}" does not parse: ${(err as Error).message}`)
    return null
  }
}

for (const [key, message] of Object.entries(reference)) inspect('en', key, message)

for (const [lang, catalog] of Object.entries(catalogs)) {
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
    if (!sameSet(a.args, b.args)) problems.push(`${lang}: "${key}" uses ${show(b.args)}, en uses ${show(a.args)}`)
    if (!sameSet(a.tags, b.tags)) problems.push(`${lang}: "${key}" tags ${show(b.tags)}, en tags ${show(a.tags)}`)
  }
}

if (problems.length > 0) {
  console.error(`i18n check failed (${problems.length}):\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`i18n check passed: ${Object.keys(reference).length} keys in en, ${Object.keys(catalogs).join(', ')} match.`)
