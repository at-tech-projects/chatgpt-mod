import { tableAt, type Table } from "../views/markdown-table.ts"

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

const columns = ({ header }: Table) => {
  const keys = header.map(normalize)
  const title = keys.findIndex((key) =>
    /^(?:ticket|titre|titre du ticket|work item|title)$/u.test(key),
  )
  const scope = keys.findIndex((key) =>
    /^(?:perimetre|description|objectif|scope|goal)$/u.test(key),
  )
  const links = keys.findIndex((key) =>
    /^(?:prerequis|dependances?|depend de|dependencies|depends on)$/u.test(key),
  )
  if (title < 0 || scope < 0) return null
  return { title, scope, links }
}

const clean = (cell: string) => cell.replace(/^\*\*(.+)\*\*$/u, "$1").trim()
const nonempty = (text: string) => text.length > 0

// A short reference must identify a single title in the entire plan, including later rows.
const match = (text: string, titles: string[]) => {
  const key = normalize(text)
  if (!key) return -1
  const exact = titles.indexOf(key)
  if (exact >= 0) return exact
  const indexes = titles.flatMap((title, i) =>
    (" " + title + " ").includes(" " + key + " ") ? [i] : [],
  )
  return indexes.length === 1 ? (indexes[0] ?? -1) : -1
}

const references = (raw: string, titles: string[]) => {
  if (!normalize(raw) || /^(?:aucune?|sans|none|neant)$/u.test(normalize(raw))) return []
  const exact = titles.indexOf(normalize(raw))
  if (exact >= 0) return [exact]
  return raw
    .split(/\s*(?:[,;+&]|\s+(?:et|and)\s+)\s*/iu)
    .filter(nonempty)
    .map((part) => match(part, titles))
}

interface TicketRow {
  readonly title: string
  readonly body: string
  /** Earlier rows this one waits for, by index. */
  readonly depends: readonly number[]
  /** Prerequisite text that names no earlier row. Empty when every reference resolved. */
  readonly unresolved: string
}

const decode = (table: Table, context: string) => {
  const fields = columns(table)
  if (!fields || table.rows.length < 2) return null
  const items = table.rows.map((cells) => ({
    title: clean(cells[fields.title] ?? ""),
    body: cells[fields.scope] ?? "",
    links: cells[fields.links] ?? "",
  }))
  const titles = items.map((item) => normalize(item.title))
  if (
    new Set(titles).size !== titles.length ||
    !titles.every(nonempty) ||
    items.some((item) => !item.body)
  )
    return null
  const rows = items.map(({ title, body, links }, index): TicketRow => {
    const refs = references(links, titles)
    const depends = [...new Set(refs.filter((i) => i >= 0 && i < index))]
    const unresolved = refs.some((i) => i < 0 || i >= index) ? links.trim() : ""
    return { title, body, depends, unresolved }
  })
  return { rows, context }
}

/** Recognize only a single ticket table. Keep examples and shared rules as context. */
export const ticketTable = (text: string) => {
  const lines = text.split("\n")
  let plan: ReturnType<typeof decode> = null
  for (let i = 0; i < lines.length; i++) {
    const table = tableAt(lines, i)
    if (!table) continue
    if (columns(table)) {
      if (plan) return null
      const context = [...lines.slice(0, i), ...lines.slice(table.next)].join("\n").trim()
      plan = decode(table, context)
      if (!plan) return null
    }
    i = table.next - 1
  }
  return plan
}
