import { Effect, FileSystem, Path } from "effect"

import type { Entry } from "./search.ts"
import { SiteError, type Source } from "./sources.ts"

export const markdown = {
  noHtmlBlocks: true,
  noHtmlSpans: true,
  headings: { ids: true },
  tables: true,
  strikethrough: true,
}

interface Heading {
  readonly text: string
  readonly id: string
  readonly level: number
}

export interface Page extends Source {
  readonly title: string
  readonly headings: ReadonlyMap<string, Heading>
  readonly links: Map<string, string>
  readonly index: readonly Entry[]
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-|-$/gu, "")

const describe = (source: Source): Page => {
  const links = new Map<string, string>()
  const headings = new Map<string, Heading>()
  const ids = new Set<string>()
  const text = Bun.markdown.render(
    source.text,
    {
      heading: (label, { level, id }) => {
        const base = slug(label) || "section"
        let anchor = base
        for (let i = 1; ids.has(anchor); i++) anchor = `${base}-${String(i)}`
        ids.add(anchor)
        headings.set(id ?? "", { id: anchor, text: label, level })
        return "\u0000"
      },
      link: (label, { href }) => {
        links.set(href, "")
        return label
      },
      image: (label, { src }) => {
        links.set(src, "")
        return label
      },
      th: (content) => `${content} `,
      td: (content) => `${content} `,
      tr: (content) => `${content}\n`,
      listItem: (content) => `${content}\n`,
      paragraph: (content) => `${content}\n`,
    },
    markdown,
  )
  const { title, index } = indexSections(source, [...headings.values()], text)
  return { ...source, title, headings, links, index }
}

const indexSections = (source: Source, sections: Heading[], text: string) => {
  const title =
    sections.find((h) => h.level === 1)?.text.replace(/^Spec — /u, "") ??
    source.label ??
    source.path
  const parts = text.split("\u0000")
  const section = source.plugin ?? source.section
  const index = sections.map((h, i) => ({
    audience: source.section,
    title: h.level === 1 ? title : h.text,
    section: h.level === 1 ? section : `${section} / ${title}`,
    href: source.route + (h.level === 1 ? "" : `#${h.id}`),
    text: parts[i + 1] ?? "",
  }))
  if (!sections.some((h) => h.level === 1))
    index.unshift({
      audience: source.section,
      title,
      section,
      href: source.route,
      text: parts[0] ?? "",
    })
  return { title, index }
}

const raster = /\.(?:png|jpe?g|gif|webp|avif)$/iu
const external = /^(?:https?:\/\/|mailto:)/iu
const repository = "https://github.com/at-tech-projects/chatgpt-mod"
const invalid = (page: Page, href: string) =>
  new SiteError({ message: `Invalid link in ${page.path}: ${href}` })

const unsafe = (file: string) => file.startsWith(".") || /[:\\]/u.test(file) || file.includes("\0")
const assetRoot = (page: Page, file: string) =>
  page.guide ?? (file.startsWith("docs/") ? "docs" : "tools/visual/references")
const resolveFile = (root: string, file: string, page: Page, assets: Set<string>) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    if (unsafe(file)) return yield* invalid(page, file)
    const target = path.join(root, file)
    if (!(yield* fs.exists(target))) return yield* invalid(page, file)
    const image = raster.test(file)
    if (
      image &&
      (page.guide !== undefined || /^(?:docs\/|tools\/visual\/references\/)/u.test(file))
    ) {
      const allowed = assetRoot(page, file)
      const actual = yield* fs.realPath(target)
      const base = path.join(yield* fs.realPath(root), allowed) + path.sep
      if (!actual.startsWith(base) || (yield* fs.stat(actual)).type !== "File")
        return yield* invalid(page, file)
      assets.add(file)
      return `/${file}`
    }
    if (page.guide !== undefined || /^docs\/(?:sdk|specs|adr|engineering)\/.*\.md$/iu.test(file))
      return yield* invalid(page, file)
    const mode = (yield* fs.stat(target)).type === "Directory" ? "tree" : "blob"
    return `${repository}/${mode}/HEAD/${encodeURI(file)}`
  })

const crossesBoundary = (page: Page, target: Page) =>
  page.section === "SDK" &&
  (target.guide !== undefined || target.path.startsWith("docs/engineering/"))

const resolveLink = (
  root: string,
  page: Page,
  href: string,
  pages: Map<string, Page>,
  assets: Set<string>,
) =>
  Effect.gen(function* () {
    if (external.test(href)) return href
    if (/^(?:\/|\\)|^[^/]*:/u.test(href) || href.trim() !== href) return yield* invalid(page, href)
    const { file, hash } = yield* Effect.try({
      try: () => {
        const url = new URL(href, `https://docs.invalid/${page.path}`)
        return {
          file: decodeURIComponent(url.pathname.slice(1)),
          hash: decodeURIComponent(url.hash.slice(1)),
        }
      },
      catch: () => invalid(page, href),
    })
    if (
      file.split("/").includes("..") ||
      (page.guide !== undefined && !file.startsWith(page.guide + "/"))
    )
      return yield* invalid(page, href)
    const target = pages.get(file) ?? pages.get(`${file.replace(/\/$/u, "")}/index.md`)
    if (target === undefined) return yield* resolveFile(root, file, page, assets)
    if (crossesBoundary(page, target)) return yield* invalid(page, href)
    if (hash === "") return target.route
    const heading = [...target.headings.values()].find((h) => h.id === hash || h.id === slug(hash))
    if (heading === undefined) return yield* invalid(page, href)
    return `${target.route}#${heading.id}`
  })

export const preparePages = (root: string, sources: readonly Source[]) =>
  Effect.gen(function* () {
    const pages = new Map<string, Page>()
    const routes = new Set(["/", "/plugins/", "/architecture/"])
    const assets = new Set<string>()
    for (const source of sources) {
      const route = source.route.toLowerCase()
      if (routes.has(route) || pages.has(source.path) || !source.text.trim()) {
        return yield* new SiteError({ message: `Empty page or duplicate route: ${source.path}` })
      }
      routes.add(route)
      pages.set(source.path, describe(source))
    }
    for (const page of pages.values()) {
      for (const href of page.links.keys()) {
        page.links.set(href, yield* resolveLink(root, page, href, pages, assets))
      }
    }
    return { pages: [...pages.values()], assets }
  })
