import { Effect } from "effect"
import { renderToStaticMarkup } from "react-dom/server"

import { markdownExports } from "../content/markdown-exports.ts"
import type { Page } from "../content/pages.ts"
import { SiteError } from "../content/sources.ts"
import { Article } from "./article.tsx"
import { Logo } from "./graphics.tsx"
import { Collection, Home } from "./home.tsx"
import { Layout } from "./layout.tsx"

export type Files = Map<string, string | Uint8Array>

const agentIndex = (pages: readonly Page[], version: string) => {
  const info = [
    "# chatgpt-mod",
    `> SDK ${version} pour les plugins de Codex. Utiliser uniquement @chatgpt-mod/sdk, @chatgpt-mod/ui, React et Effect. Monter les composants sur les ancres publiques. Aucun accès direct au DOM de Codex ou au protocole interne.`,
    "Tester avec un simulateur sans IA. Sur les versions officielles, la délégation stricte reste bloquée sans garantie de protection du parent.",
    "[Documentation complète](/llms-full.txt)",
  ].join("\n\n")
  const groups = [
    ["Développer et tester un plugin", "SDK"],
    ["Utiliser les plugins officiels", "Plugins"],
    ["Comprendre les décisions techniques", "Architecture"],
  ]
  const sections = groups.map(([title, section]) => {
    const links = pages
      .filter((page) => page.section === section)
      .map(
        (page) =>
          `- [${page.title.replaceAll(/[\r\n[\]]/gu, " ")}](${encodeURI("/" + page.published)})`,
      )
    return `## ${title ?? ""}\n\n${links.join("\n")}`
  })
  return [info, ...sections].join("\n\n") + "\n"
}

const html = (view: React.ReactNode) => "<!doctype html>" + renderToStaticMarkup(view)

export const renderSite = (pages: readonly Page[], version: string) => {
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
  const publishedByRoute = new Map(pages.map((page) => [page.route, "/" + page.published]))
  const index = agentIndex(pages, version)
  const full = [index]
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
    full.push(exported.full)
  }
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
