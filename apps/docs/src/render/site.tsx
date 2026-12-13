import { Effect } from "effect"
import { renderToStaticMarkup } from "react-dom/server"

import { markdownExports } from "../content/markdown-exports.ts"
import type { Page } from "../content/pages.ts"
import { SiteError } from "../content/sources.ts"
import { Article } from "./article.tsx"
import { Logo } from "./graphics.tsx"
import { Collection, Home } from "./home.tsx"
import { Layout, readingOrder } from "./layout.tsx"

export type Files = Map<string, string | Uint8Array>

const agentIndex = (pages: readonly Page[], version: string, sdkOnly = false) => {
  const info = [
    "# chatgpt-mod",
    `> SDK ${version} pour Codex Desktop. Les chemins commençant par / sont relatifs à la racine du portail.`,
    "Pour développer, commencer par l’API, puis choisir une capacité et son test. Importer uniquement @chatgpt-mod/sdk, @chatgpt-mod/ui, React et Effect. Réserver @chatgpt-mod/sdk/testing aux tests. Utiliser les ancres publiques et les services typés.",
    "Windows et macOS ont des modes de lancement distincts. Vérifier la disponibilité sur le profil exact. Une simulation ou un contrôle local ne prouve pas la protection stricte du parent.",
  ]
  if (!sdkOnly)
    info.push(
      "[SDK seul](/llms-sdk.txt) · [Toutes les rubriques](/llms-full.txt) · [Recherche par section au format JSON](/search.json)",
    )
  const groups = [
    ["Développer et tester", "SDK"],
    ["Utiliser les plugins officiels", "Plugins"],
    ["Maintenir le projet et consulter l’historique", "Architecture"],
  ] as const
  for (const [title, section] of groups) {
    const links = pages
      .filter((page) => page.section === section)
      .map((page) => {
        const label =
          page.plugin === undefined || page.title.includes(page.plugin)
            ? page.title
            : `${page.plugin} · ${page.title}`
        return `- [${label.replaceAll(/[\r\n[\]]/gu, " ")}](${encodeURI("/" + page.published)})`
      })
    if (links.length > 0) info.push(`## ${title}\n\n${links.join("\n")}`)
  }
  return info.join("\n\n") + "\n"
}

const html = (view: React.ReactNode) => "<!doctype html>" + renderToStaticMarkup(view)

const landingPages = (pages: readonly Page[], version: string) => {
  const files: Files = new Map([
    [
      "/",
      html(
        <Layout pages={pages} title="SDK de plugins" section="SDK" route="/">
          <Home pages={pages} version={version} />
        </Layout>,
      ),
    ],
  ])
  for (const section of ["Plugins", "Architecture"] as const) {
    const route = `/${section.toLowerCase()}/`
    files.set(
      route,
      html(
        <Layout pages={pages} title={section} section={section} route={route}>
          <Collection pages={pages} plugins={section === "Plugins"} />
        </Layout>,
      ),
    )
  }
  return files
}

export const renderSite = (documents: readonly Page[], version: string) => {
  const pages = documents.toSorted((a, b) => readingOrder(a) - readingOrder(b))
  const files = landingPages(pages, version)
  const publishedByRoute = new Map(pages.map((page) => [page.route, "/" + page.published]))
  const index = agentIndex(pages, version)
  const full = [index]
  const sdk = [
    agentIndex(
      pages.filter((page) => page.section === "SDK"),
      version,
      true,
    ),
  ]
  for (const page of pages) {
    files.set(
      page.route,
      html(
        <Layout
          pages={pages}
          title={page.title}
          section={page.section}
          route={page.route}
          page={page}
        >
          <Article page={page} />
        </Layout>,
      ),
    )
    const exported = markdownExports(page, publishedByRoute)
    files.set("/" + page.published, exported.standalone)
    const chapter = `Source [/${page.published}](${encodeURI("/" + page.published)}) · ${page.section}\n\n${exported.full}`
    full.push(chapter)
    if (page.section === "SDK") sdk.push(chapter)
  }
  addLegacyRoutes(files, pages)
  files.set("/llms-sdk.txt", sdk.join("\n\n---\n\n"))
  files.set("/favicon.svg", renderToStaticMarkup(<Logo />))
  files.set("/llms.txt", index)
  files.set("/llms-full.txt", full.join("\n\n---\n\n"))
  files.set("/search.json", JSON.stringify(pages.flatMap((page) => page.index)))
  return files
}

const references = (content: string) => {
  const ids = new Set<string>()
  const urls = new Set<string>()
  new HTMLRewriter()
    .on("[id]", {
      element(el) {
        ids.add(el.getAttribute("id") ?? "")
      },
    })
    .on("[src], [href]", {
      element(el) {
        const url = el.getAttribute("src") ?? el.getAttribute("href") ?? ""
        if (el.tagName === "img" && url.startsWith("data:image/svg+xml;charset=utf-8,")) return
        urls.add(url)
      },
    })
    .transform(content)
  return { ids, urls }
}

const referencesByRoute = (files: Files, documents: readonly Page[]) => {
  const pages = new Map<string, ReturnType<typeof references>>()
  for (const [url, content] of files) {
    if (url.endsWith("/") && typeof content === "string") pages.set(url, references(content))
  }
  for (const document of documents) {
    const page = pages.get(document.route)
    for (const entry of document.index) page?.urls.add(entry.href)
  }
  return pages
}

export const checkSite = (files: Files, documents: readonly Page[]) =>
  Effect.gen(function* () {
    const pages = referencesByRoute(files, documents)
    for (const [from, { urls }] of pages) {
      for (const url of urls) {
        if (/^(?:https?:\/\/|mailto:)/iu.test(url)) continue
        const [path = "", id] = url.split("#")
        const to = path === "" ? from : path
        if (!files.has(to) || (id !== undefined && pages.get(to)?.ids.has(id) !== true)) {
          return yield* new SiteError({ message: `Broken link: ${from} -> ${url}` })
        }
      }
    }
  })

const addLegacyRoutes = (files: Files, pages: readonly Page[]) => {
  // Keep old bookmarks out of the index and serve each article only at its new URL.
  for (const { previousSpec, route, published } of pages) {
    if (previousSpec === undefined) continue
    const old = "/sdk/" + previousSpec.slice(0, -3) + "/"
    const raw = "/docs/specs/" + previousSpec
    if (files.has(old) || files.has(raw)) throw new Error(`Duplicate legacy route: ${old}`)
    files.set(
      old,
      html(
        <html lang="fr">
          <head>
            <meta charSet="utf-8" />
            <title>Page déplacée</title>
            <meta httpEquiv="refresh" content={`0; url=${encodeURI(route)}`} />
          </head>
          <body>
            <a href={route}>Consulter la page dans Architecture</a>
          </body>
        </html>,
      ),
    )
    files.set(raw, `[Cette page a déménagé](/${encodeURI(published)})\n`)
  }
}
