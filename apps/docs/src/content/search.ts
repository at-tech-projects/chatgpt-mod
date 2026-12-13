export interface Entry {
  readonly title: string
  readonly section: string
  readonly href: string
  readonly text: string
}

const fold = (text: string) => text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase()

export const search = (entries: readonly Entry[], query: string) => {
  const terms = fold(query.trim()).split(/\s+/u)
  return entries
    .flatMap((entry) => {
      const title = fold(entry.title)
      const body = fold(`${entry.section} ${entry.text}`)
      if (!terms.every((term) => title.includes(term) || body.includes(term))) return []
      const score = terms.reduce(
        (sum, term) => sum + (title.startsWith(term) ? 4 : Number(title.includes(term))),
        0,
      )
      return [{ entry, score }]
    })
    .toSorted((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((row) => row.entry)
}
