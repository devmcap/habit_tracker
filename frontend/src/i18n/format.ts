// A small ICU MessageFormat subset, enough for this app's catalogs:
//   {name}                                   interpolation (numbers are locale-formatted)
//   {n, plural, =0 {…} one {# day} other {# days}}   plurals via Intl.PluralRules, `#` = n
//   {x, select, a {…} other {…}}             select
//   <b>…</b>                                 tags, rendered by the caller (e.g. as <strong>)
// No React here: `formatParts` returns strings plus whatever the tag renderers return.

export type MessageValue = string | number
export type MessageValues = Record<string, MessageValue>

type Node =
  | string
  | { kind: 'arg'; name: string }
  | { kind: 'pound' }
  | { kind: 'plural' | 'select'; name: string; options: Record<string, Node[]> }
  | { kind: 'tag'; name: string; children: Node[] }

class Parser {
  private i = 0
  private readonly src: string

  constructor(src: string) {
    this.src = src
  }

  parse(): Node[] {
    const nodes = this.nodes(false, null, null)
    if (this.i < this.src.length) throw this.error('unexpected "}"')
    return nodes
  }

  private error(msg: string): Error {
    return new Error(`Bad message (${msg} at ${this.i}): ${this.src}`)
  }

  /** Parse until the end, a closing brace (inside a branch) or the closing tag. */
  private nodes(inBranch: boolean, closingTag: string | null, pluralArg: string | null): Node[] {
    const out: Node[] = []
    let text = ''
    const flush = () => {
      if (text) out.push(text)
      text = ''
    }
    const s = this.src
    while (this.i < s.length) {
      const c = s[this.i]!
      if (c === '}') {
        if (!inBranch) throw this.error('unexpected "}"')
        break
      }
      if (c === '{') {
        flush()
        out.push(this.argument())
        continue
      }
      if (c === '#' && pluralArg !== null) {
        flush()
        out.push({ kind: 'pound' })
        this.i++
        continue
      }
      if (c === '<') {
        const close = /^<\/([a-z]+)>/.exec(s.slice(this.i))
        if (close) {
          if (close[1] !== closingTag) throw this.error(`unexpected </${close[1]}>`)
          break
        }
        const open = /^<([a-z]+)>/.exec(s.slice(this.i))
        if (open) {
          flush()
          const name = open[1]!
          this.i += open[0].length
          const children = this.nodes(inBranch, name, pluralArg)
          const end = `</${name}>`
          if (!s.startsWith(end, this.i)) throw this.error(`missing ${end}`)
          this.i += end.length
          out.push({ kind: 'tag', name, children })
          continue
        }
      }
      text += c
      this.i++
    }
    if (closingTag !== null && !s.startsWith(`</${closingTag}>`, this.i)) throw this.error(`missing </${closingTag}>`)
    flush()
    return out
  }

  private word(): string {
    this.ws()
    const m = /^[A-Za-z0-9_=-]+/.exec(this.src.slice(this.i))
    if (!m) throw this.error('expected a name')
    this.i += m[0].length
    this.ws()
    return m[0]
  }

  private ws(): void {
    while (this.i < this.src.length && /\s/.test(this.src[this.i]!)) this.i++
  }

  private expect(c: string): void {
    if (this.src[this.i] !== c) throw this.error(`expected "${c}"`)
    this.i++
  }

  private argument(): Node {
    this.expect('{')
    const name = this.word()
    if (this.src[this.i] === '}') {
      this.i++
      return { kind: 'arg', name }
    }
    this.expect(',')
    const type = this.word()
    if (type !== 'plural' && type !== 'select') throw this.error(`unknown argument type "${type}"`)
    this.expect(',')
    const options: Record<string, Node[]> = {}
    for (;;) {
      this.ws()
      if (this.src[this.i] === '}') {
        this.i++
        break
      }
      const key = this.word()
      this.expect('{')
      options[key] = this.nodes(true, null, type === 'plural' ? name : null)
      this.expect('}')
    }
    if (!options.other) throw this.error(`"${name}" needs an "other" option`)
    return { kind: type, name, options }
  }
}

const astCache = new Map<string, Node[]>()

function parse(message: string): Node[] {
  let ast = astCache.get(message)
  if (!ast) {
    ast = new Parser(message).parse()
    astCache.set(message, ast)
  }
  return ast
}

/** Argument types and fixed branches. Plural categories can differ by language. */
export function messageSignature(message: string): Set<string> {
  const signature = new Set<string>()
  const walk = (nodes: Node[]) => {
    for (const n of nodes) {
      if (typeof n === 'string' || n.kind === 'pound') continue
      if (n.kind === 'arg') signature.add(`arg:${n.name}`)
      else if (n.kind === 'tag') walk(n.children)
      else {
        const branches = Object.keys(n.options).filter((key) => n.kind === 'select' || key.startsWith('='))
        signature.add(`${n.kind}:${n.name}[${branches.sort().join(', ')}]`)
        Object.values(n.options).forEach(walk)
      }
    }
  }
  walk(parse(message))
  return signature
}

/** Tag names used by a message (e.g. "b"), for catalog checks. */
export function messageTags(message: string): Set<string> {
  const tags = new Set<string>()
  const walk = (nodes: Node[]) => {
    for (const n of nodes) {
      if (typeof n === 'string' || n.kind === 'pound' || n.kind === 'arg') continue
      if (n.kind === 'tag') {
        tags.add(n.name)
        walk(n.children)
      } else Object.values(n.options).forEach(walk)
    }
  }
  walk(parse(message))
  return tags
}

const pluralCache = new Map<string, Intl.PluralRules>()
const numberCache = new Map<string, Intl.NumberFormat>()

export function pluralRules(locale: string): Intl.PluralRules {
  let r = pluralCache.get(locale)
  if (!r) {
    r = new Intl.PluralRules(locale)
    pluralCache.set(locale, r)
  }
  return r
}

/** Grouping always on, so 1770 reads "1,770" / "1.770" (CLDR skips it for 4-digit numbers in Spanish). */
export function numberFormat(locale: string): Intl.NumberFormat {
  let f = numberCache.get(locale)
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, { useGrouping: 'always' } as Intl.NumberFormatOptions)
    } catch {
      f = new Intl.NumberFormat(locale)
    }
    numberCache.set(locale, f)
  }
  return f
}

export type TagRenderer<T> = (children: (string | T)[]) => T

/**
 * Format a message into parts. Adjacent strings are merged, so a message without
 * tags always yields a single string.
 */
export function formatParts<T>(
  message: string,
  values: MessageValues,
  locale: string,
  tags: Record<string, TagRenderer<T>> = {},
): (string | T)[] {
  const out: (string | T)[] = []
  const push = (p: string | T) => {
    const last = out[out.length - 1]
    if (typeof p === 'string' && typeof last === 'string') out[out.length - 1] = last + p
    else out.push(p)
  }
  const show = (v: MessageValue | undefined, name: string): string => {
    if (v === undefined) {
      if (import.meta.env?.DEV) console.warn(`i18n: missing value "${name}" for: ${message}`)
      return `{${name}}`
    }
    return typeof v === 'number' ? numberFormat(locale).format(v) : v
  }

  const walk = (nodes: Node[], pound: number | null, into: (p: string | T) => void) => {
    for (const n of nodes) {
      if (typeof n === 'string') into(n)
      else if (n.kind === 'arg') into(show(values[n.name], n.name))
      else if (n.kind === 'pound') into(pound === null ? '#' : numberFormat(locale).format(pound))
      else if (n.kind === 'tag') {
        const children: (string | T)[] = []
        walk(n.children, pound, (p) => {
          const last = children[children.length - 1]
          if (typeof p === 'string' && typeof last === 'string') children[children.length - 1] = last + p
          else children.push(p)
        })
        const render = tags[n.name]
        if (render) into(render(children))
        else children.forEach(into)
      } else if (n.kind === 'plural') {
        const raw = values[n.name]
        const num = typeof raw === 'number' ? raw : Number(raw)
        const branch = n.options[`=${num}`] ?? n.options[pluralRules(locale).select(num)] ?? n.options.other!
        walk(branch, num, into)
      } else {
        const key = String(values[n.name] ?? 'other')
        walk(n.options[key] ?? n.options.other!, pound, into)
      }
    }
  }
  walk(parse(message), null, push)
  return out
}

/** Format a message to plain text (tags keep their content). */
export function formatMessage(message: string, values: MessageValues, locale: string): string {
  return formatParts<string>(message, values, locale).join('')
}
