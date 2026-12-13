export interface Entry {
  readonly title: string
  readonly section: string
  readonly audience: string
  readonly href: string
  readonly text: string
}

const isLocalLink = (value: unknown) => typeof value === "string" && /^\/[^/\\]/u.test(value)

const isEntry = (entry: unknown): entry is Entry =>
  typeof entry === "object" &&
  entry !== null &&
  "audience" in entry &&
  typeof entry.audience === "string" &&
  "href" in entry &&
  isLocalLink(entry.href) &&
  "title" in entry &&
  typeof entry.title === "string" &&
  "section" in entry &&
  typeof entry.section === "string" &&
  "text" in entry &&
  typeof entry.text === "string"

export const parseIndex = (data: unknown): Entry[] => {
  if (!Array.isArray(data) || !data.every(isEntry)) throw new Error("Invalid search index")
  return data
}

const fold = (text: string) =>
  text.normalize("NFD").replaceAll(/\p{M}/gu, "").replaceAll("’", "'").toLowerCase()

// Split qualified API names so Sessions.createGuarded also matches a table
// headed "Sessions" with a row containing only "createGuarded".
const words = (value: string) => value.split(/[\s.()]+/u).filter(Boolean)

export const search = (entries: readonly Entry[], query: string, audience = "") => {
  const phrase = fold(query.trim())
  const terms = words(phrase)
  return entries
    .flatMap((entry) => {
      if (audience && audience !== entry.audience) return []
      const title = fold(entry.title)
      const section = fold(entry.section)
      const body = fold(entry.text)
      if (
        !terms.every(
          (term) => title.includes(term) || section.includes(term) || body.includes(term),
        )
      )
        return []
      const heading = !entry.href.includes("#")
      const score = terms.reduce(
        (sum, term) =>
          sum +
          (title.startsWith(term) ? 8 : title.includes(term) ? 5 : section.includes(term) ? 2 : 1),
        Number(heading) +
          (title === phrase ? 12 : 0) +
          (phrase && body.includes(phrase) ? 2 : 0) +
          (heading && section === phrase ? 10 : 0),
      )
      return [{ entry, score }]
    })
    .toSorted((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((row) => row.entry)
}

export const excerpt = (entry: Entry, query: string) => {
  const text = entry.text.replaceAll(/\s+/gu, " ").trim()
  const body = fold(text)
  const term = words(fold(query))
    .toSorted((a, b) => b.length - a.length)
    .find((word) => body.includes(word))
  const start = term === undefined ? 0 : Math.max(0, body.indexOf(term) - 42)
  return (
    (start ? "…" : "") + text.slice(start, start + 145) + (text.length > start + 145 ? "…" : "")
  )
}
