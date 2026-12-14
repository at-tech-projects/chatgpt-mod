import { tableAt, type Table } from "../views/markdown-table.ts"

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

// Column and field names, compared after normalize(). Each set lists common French and English
// wordings seen in proposals. An unknown header keeps the table out of the import.
const names = {
  title:
    /^(?:tickets?|titres?|titre du ticket|intitule|sujet|fonctionnalites?|livrables?|work items?|titles?|features?|user stor(?:y|ies)|deliverables?)(?: proposes?| proposees?| suggeres?| suggerees?| proposed| suggested)?$/u,
  scope:
    /^(?:perimetre|description|objectifs?|contenu|details?|portee|resume|travail a faire|a faire|scope|goals?|objectives?|summary|content)$/u,
  links:
    /^(?:pre ?requis|dependances?|depend de|depend(?:ant)? de|bloque par|apres|dependencies|dependency|depends on|prerequisites?|blocked by|requires|after)$/u,
}
const none =
  /^(?:aucune?|aucun pre ?requis|pas de pre ?requis|sans|rien|neant|independant|none|no|n a|nothing)$/u

const columns = ({ header }: Table) => {
  const keys = header.map(normalize)
  // "| Ticket | Titre | ... |" often numbers the rows in its first column. Prefer the title.
  const named = keys.findIndex((key) => /^(?:titres?|titre du ticket|intitule|titles?)$/u.test(key))
  const title = named >= 0 ? named : keys.findIndex((key) => names.title.test(key))
  const scope = keys.findIndex((key) => names.scope.test(key))
  const links = keys.findIndex((key) => names.links.test(key))
  if (title < 0 || scope < 0) return null
  return { title, scope, links }
}

const emphasis = /\*\*|__|(?<!\w)[*_](?!\s)|(?<!\s)[*_](?!\w)/gu
const clean = (cell: string) => cell.replaceAll(emphasis, "").trim()
const nonempty = (text: string) => text.length > 0

interface Candidate {
  readonly title: string
  readonly body: string
  readonly links: string
  /** Number shown by the proposal, used by references such as "1" or "Ticket 2". */
  readonly number: number
}

// A short reference must identify a single title in the entire plan, including later rows.
const byTitle = (key: string, titles: readonly string[]) => {
  if (!key) return -1
  const exact = titles.indexOf(key)
  if (exact >= 0) return exact
  const indexes = titles.flatMap((title, i) =>
    (" " + title + " ").includes(" " + key + " ") ? [i] : [],
  )
  return indexes.length === 1 ? (indexes[0] ?? -1) : -1
}

const numbered = /^(?:(?:ticket|tache|lot|etape|item|task|element|n|no|numero) )?t?(\d{1,3})$/u
const byNumber = (key: string, numbers: readonly number[]) => {
  const found = numbered.exec(key)?.[1]
  if (found === undefined) return -1
  const value = Number(found)
  const indexes = numbers.flatMap((number, i) => (number === value ? [i] : []))
  return indexes.length === 1 ? (indexes[0] ?? -1) : -1
}

const resolve = (text: string, titles: readonly string[], numbers: readonly number[]) => {
  const key = normalize(text)
  const direct = byTitle(key, titles)
  return direct >= 0 ? direct : byNumber(key, numbers)
}

// "Ticket 1 (période)" names the same row twice. Accept either part, never two different rows.
const match = (part: string, titles: readonly string[], numbers: readonly number[]) => {
  const whole = resolve(part, titles, numbers)
  if (whole >= 0) return whole
  const inner = /^(.*?)\s*\(([^()]*)\)\s*$/u.exec(part)
  if (!inner) return -1
  const found = [inner[1] ?? "", inner[2] ?? ""]
    .map((piece) => resolve(piece, titles, numbers))
    .filter((index) => index >= 0)
  return new Set(found).size === 1 ? (found[0] ?? -1) : -1
}

const references = (raw: string, titles: readonly string[], numbers: readonly number[]) => {
  const key = normalize(raw)
  if (!key || none.test(key)) return []
  const exact = titles.indexOf(key)
  if (exact >= 0) return [exact]
  return raw
    .split(/\s*(?:[,;+&]|\s+(?:et|and)\s+)\s*/iu)
    .filter((part) => normalize(part) !== "")
    .map((part) => match(part, titles, numbers))
}

interface TicketRow {
  readonly title: string
  readonly body: string
  /** Earlier rows this one waits for, by index. */
  readonly depends: readonly number[]
  /** Prerequisite text that names no earlier row. Empty when every reference resolved. */
  readonly unresolved: string
}

const rowsOf = (items: readonly Candidate[]) => {
  const titles = items.map((item) => normalize(item.title))
  if (
    items.length < 2 ||
    new Set(titles).size !== titles.length ||
    !titles.every(nonempty) ||
    items.some((item) => !item.body)
  )
    return null
  const numbers = items.map((item) => item.number)
  return items.map(({ title, body, links }, index): TicketRow => {
    const refs = references(links, titles, numbers)
    const depends = [...new Set(refs.filter((i) => i >= 0 && i < index))]
    const unresolved = refs.some((i) => i < 0 || i >= index) ? links.trim() : ""
    return { title, body, depends, unresolved }
  })
}

const decode = (table: Table) => {
  const fields = columns(table)
  if (!fields) return null
  return rowsOf(
    table.rows.map((cells, index) => ({
      title: clean(cells[fields.title] ?? ""),
      body: cells[fields.scope] ?? "",
      links: cells[fields.links] ?? "",
      number: index + 1,
    })),
  )
}

type Plan = { readonly rows: readonly TicketRow[]; readonly context: string }
type Found = Plan | "ambiguous" | null

const fromTable = (lines: readonly string[]): Found => {
  let plan: Found = null
  for (let i = 0; i < lines.length; i++) {
    const table = tableAt(lines, i)
    if (!table) continue
    if (columns(table)) {
      if (plan) return "ambiguous"
      const rows = decode(table)
      if (!rows) return "ambiguous"
      const context = [...lines.slice(0, i), ...lines.slice(table.next)]
        .join("\n")
        .replaceAll(/\n{3,}/gu, "\n\n")
        .trim()
      plan = { rows, context }
    }
    i = table.next - 1
  }
  return plan
}

// A numbered item, possibly inside a heading: "1. **Titre**", "2) Titre", "### 3. Titre".
const itemStart = /^ ?(?:#{1,6}\s+)?(\d{1,3})[.)]\s+(\S.*)$/u
const field = (line: string) => {
  const text = line.replaceAll(emphasis, "").replace(/^\s*(?:[-*+•]\s+)?/u, "")
  const colon = /^([^:：]{1,40})[:：]\s*(.*)$/u.exec(text)
  if (!colon) return null
  const name = normalize(colon[1] ?? "")
  const value = (colon[2] ?? "").trim()
  if (names.links.test(name)) return { kind: "links" as const, value }
  if (names.scope.test(name)) return { kind: "scope" as const, value }
  return null
}
// "Ticket 2 · Titre" or "**Titre** — détail": keep the title, move the detail to the body.
const heading = (raw: string) => {
  const strong = /^\*\*(.+?)\*\*\s*(?:[:·—–-]\s*(.*))?$/u.exec(raw.trim())
  const [title, rest] = strong ? [strong[1] ?? "", strong[2] ?? ""] : [raw, ""]
  return {
    title: clean(title)
      .replace(/^(?:ticket|t[aâ]che|lot|task)\s*\d+\s*[:·—–-]\s*/iu, "")
      .replace(/\s*[:：]$/u, "")
      .trim(),
    rest: clean(rest),
  }
}

interface Draft {
  number: number
  title: string
  scope: string | null
  links: string | null
  extra: string[]
}

// The first item cannot wait for an earlier one. Only it may omit the prerequisite line.
const finish = (draft: Draft, index: number): Candidate | null =>
  draft.links === null && index > 0
    ? null
    : {
        title: draft.title,
        number: draft.number,
        links: draft.links ?? "",
        body: [draft.scope ?? "", ...draft.extra].filter(nonempty).join("\n") || draft.title,
      }

const startItem = (found: RegExpExecArray): Draft => {
  const { title, rest } = heading(found[2] ?? "")
  return { number: Number(found[1]), title, scope: null, links: null, extra: rest ? [rest] : [] }
}

// After a blank line, only an indented line still belongs to the item.
const addLine = (draft: Draft, line: string, blank: boolean) => {
  if (blank && !/^\s{2,}\S/u.test(line)) return false
  const entry = field(line)
  if (entry?.kind === "links") draft.links = entry.value
  else if (entry) draft.scope = entry.value
  else draft.extra.push(clean(line.replace(/^\s*[-*+•]\s+/u, "")))
  return true
}

const listAt = (lines: readonly string[], start: number) => {
  const drafts: Draft[] = []
  let blank = false
  let next = start
  for (; next < lines.length; next++) {
    const line = lines[next] ?? ""
    const item = itemStart.exec(line)
    const current = drafts.at(-1)
    if (item) drafts.push(startItem(item))
    else if (line.trim() === "") {
      blank = true
      continue
    } else if (!current || !addLine(current, line, blank)) break
    blank = false
  }
  // A trailing blank line belongs to the context, not to the list.
  while (next > start && (lines[next - 1] ?? "").trim() === "") next--
  return { drafts, next }
}

const fromList = (lines: readonly string[]): Found => {
  let plan: Found = null
  for (let i = 0; i < lines.length; i++) {
    if (!itemStart.test(lines[i] ?? "")) continue
    const { drafts, next } = listAt(lines, i)
    const items = drafts.map(finish)
    // Items must name their prerequisites. Other numbered lists stay in the context.
    if (drafts.some((draft) => draft.links !== null)) {
      if (plan || items.some((item) => item === null)) return "ambiguous"
      const rows = rowsOf(items.filter((item) => item !== null))
      if (!rows) return "ambiguous"
      const context = [...lines.slice(0, i), ...lines.slice(next)]
        .join("\n")
        .replaceAll(/\n{3,}/gu, "\n\n")
        .trim()
      plan = { rows, context }
    }
    i = next - 1
  }
  return plan
}

/**
 * Recognize a single proposed split, written as a ticket table or as a numbered list whose items
 * each carry a prerequisite line. Keep examples and shared rules as context. Two candidates, or a
 * malformed one, import nothing.
 */
export const ticketPlan = (text: string): Plan | null => {
  const lines = text.split("\n")
  const table = fromTable(lines)
  const list = fromList(lines)
  if (table === "ambiguous" || list === "ambiguous" || (table && list)) return null
  return table ?? list
}
