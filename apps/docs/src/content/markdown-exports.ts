import { markdown, type Page } from "./pages.ts"

const origin = "https://docs.invalid/"
const external = /^(?:https?:\/\/|mailto:)/iu

const destinations = (page: Page, publishedByRoute: ReadonlyMap<string, string>) => {
  const links = new Map<string, { standalone: string; full: string }>()
  for (const [href, resolved] of page.links) {
    if (external.test(href)) continue
    const route = resolved.split("#", 1)[0] ?? ""
    const published = publishedByRoute.get(route)
    const source = new URL(href, origin + page.path)
    const standalone = new URL(href, origin + page.published)
    const path = published ?? decodeURIComponent(source.pathname)
    const repositoryLink = published === undefined && external.test(resolved)
    const destination = repositoryLink
      ? resolved
      : path.split("/").map(encodeURIComponent).join("/")
    const suffix = href.match(/[?#].*$/u)?.[0] ?? ""
    const full = destination.replaceAll("(", "%28").replaceAll(")", "%29") + suffix
    const sameLocation = decodeURIComponent(standalone.pathname) === path
    links.set(href, {
      standalone: sameLocation && !repositoryLink ? href : full,
      full,
    })
  }
  return links
}

export const markdownExports = (page: Page, publishedByRoute: ReadonlyMap<string, string>) => {
  const links = destinations(page, publishedByRoute)
  if (links.size === 0) return { standalone: page.text, full: page.text }

  // Tag possible destination starts in a copy. Bun reports the tags on real links,
  // including reference links, while code and ordinary text never produce callbacks.
  let marker = "md-export-"
  while (page.text.includes(marker)) marker += "-"
  const starts: number[] = []
  const marked = page.text.replaceAll(
    /(?:\]\(|\[(?:\\.|[^[\]\\\r\n])+\]:)[ \t]*(?:\r?\n[ \t]*(?:>[ \t]*)*)?<?/gu,
    (opening, offset: number) => {
      starts.push(offset + opening.length)
      return opening + marker + String(starts.length - 1) + "-"
    },
  )
  const edits = new Map<number, { length: number; standalone: string; full: string }>()
  const tag = new RegExp(`^${marker}(\\d+)-`, "u")
  const record = (markedHref: string) => {
    const match = tag.exec(markedHref)
    if (match === null) return ""
    const start = starts[Number(match[1])]
    const href = markedHref.slice(match[0].length)
    const replacement = links.get(href)
    if (start !== undefined && replacement !== undefined && page.text.startsWith(href, start)) {
      edits.set(start, { length: href.length, ...replacement })
    }
    return ""
  }
  Bun.markdown.render(
    marked,
    { link: (_, { href }) => record(href), image: (_, { src }) => record(src) },
    markdown,
  )

  let offset = 0
  let standalone = ""
  let full = ""
  for (const [start, edit] of [...edits].toSorted(([a], [b]) => a - b)) {
    const before = page.text.slice(offset, start)
    standalone += before + edit.standalone
    full += before + edit.full
    offset = start + edit.length
  }
  const tail = page.text.slice(offset)
  return { standalone: standalone + tail, full: full + tail }
}
