import type { ReactNode } from "react"

import type { Page } from "../content/pages.ts"
import { Icon, Logo } from "./graphics.tsx"

const tabs = { SDK: "/", Plugins: "/plugins/", Architecture: "/architecture/" }
const Tabs = ({ section }: { section: Page["section"] }) => (
  <nav className="tabs" aria-label="Rubriques">
    {Object.entries(tabs).map(([label, url]) => (
      <a key={url} href={url} aria-current={section === label ? "page" : undefined}>
        {label}
      </a>
    ))}
  </nav>
)

const SearchScopes = () => (
  <div className="scopes" role="group" aria-label="Filtrer par rubrique">
    {["Toutes", ...Object.keys(tabs)].map((name, i) => (
      <button key={name} type="button" aria-pressed={i === 0} value={i === 0 ? "" : name}>
        {name}
      </button>
    ))}
  </div>
)

const Header = ({ section }: { section: Page["section"] }) => (
  <header>
    <a href="#contenu" className="skip">
      Aller au contenu
    </a>
    <button
      className="mobile"
      id="toggle"
      aria-expanded="false"
      aria-label="Menu"
      aria-controls="rail"
    >
      <Icon name="menu" />
      <Icon name="close" />
    </button>
    <a href="/" className="logo">
      <Logo />
      chatgpt-mod <span>/</span> <small>Docs</small>
    </a>
    <Tabs section={section} />
    <button id="open" aria-label="Rechercher" aria-haspopup="dialog">
      <Icon name="search" />
      <span>Rechercher…</span>
      <kbd>Ctrl K</kbd>
    </button>
    <button id="theme" aria-label="Changer de thème" title="Changer de thème">
      <Icon name="theme" />
      <Icon name="sun" />
    </button>
    <dialog aria-label="Recherche locale" id="search">
      <div className="field">
        <Icon name="search" />
        <input
          type="search"
          autoComplete="off"
          aria-label="Rechercher dans la documentation"
          placeholder="Rechercher dans la documentation…"
        />
        <form method="dialog">
          <button aria-label="Fermer">
            <Icon name="close" />
          </button>
        </form>
      </div>
      <SearchScopes />
      <div id="results" aria-live="polite" />
    </dialog>
  </header>
)

const topics = new Map([
  ["Prise en main", ["plugin-api", "plugin-platform", "testing-plugins", "reference/composition"]],
  ["Interface", ["hooks", "ui-kit", "composer-above", "resizable-panels", "session-surfaces"]],
  [
    "Sessions et agents",
    ["sessions", "session-control", "parent-hooks", "coordination-models", "compaction"],
  ],
  ["Données et tâches", ["storage", "trackers", "workflows", "command-evidence"]],
  [
    "Copies de travail",
    ["readonly-worktrees", "worktree-commits", "agent-retirement", "worktree-release"],
  ],
  ["Installation et compatibilité", ["registry", "patcher", "compatibility", "fidelity"]],
])
const order = [...topics.values()].flat()
export const readingOrder = (page: Page) => {
  const position = order.findIndex((key) => page.route === `/sdk/${key}/`)
  return position < 0 ? order.length : position
}
export const bucket = (p: Page) => {
  if (p.plugin !== undefined) return p.plugin
  if (p.path.startsWith("docs/engineering/")) return "Études techniques"
  if (p.section === "Architecture")
    return p.path.startsWith("docs/adr/") ? "Décisions techniques" : "Projet"
  for (const [topic, keys] of topics) {
    if (keys.some((key) => p.route === `/sdk/${key}/`)) return topic
  }
  return "Référence"
}

interface Frame {
  readonly section: Page["section"]
  readonly route: string
  readonly pages: readonly Page[]
}

const Rail = ({ section, route, pages }: Frame) => {
  const groups = Map.groupBy(
    pages.filter((p) => p.section === section),
    bucket,
  )
  const names = section === "SDK" ? [...topics.keys(), "Référence"] : [...groups.keys()]
  const home = tabs[section]
  return (
    <aside id="rail">
      <Tabs section={section} />
      <nav aria-label="Pages">
        <a className="start" href={home} aria-current={route === home ? "page" : undefined}>
          <Icon name="home" />
          Vue d’ensemble
        </a>
        {names.map((name) => {
          const items = groups.get(name)
          if (items === undefined) return null
          return (
            <section key={name}>
              <h2>{name}</h2>
              {items.map((p) => (
                <a
                  key={p.route}
                  href={p.route}
                  aria-current={route === p.route ? "page" : undefined}
                >
                  {p.title}
                </a>
              ))}
            </section>
          )
        })}
      </nav>
    </aside>
  )
}

const Toc = ({ page }: { page: Page }) => {
  const headings = [...page.headings.values()].filter((h) => h.level === 2)
  return (
    <aside className="toc">
      {headings.length > 0 && (
        <nav aria-label="Sommaire">
          <h2>Sur cette page</h2>
          {headings.map((h) => (
            <a href={`#${h.id}`} key={h.id}>
              {h.text}
            </a>
          ))}
        </nav>
      )}
      {page.section === "SDK" && (
        <a href="/llms-sdk.txt">
          <Icon name="book" />
          SDK pour les agents
        </a>
      )}
      <a href="/llms.txt">
        <Icon name="file" />
        Index pour les agents
      </a>
    </aside>
  )
}

interface LayoutProps extends Frame {
  readonly page?: Page
  readonly title: string
  readonly children: ReactNode
}

export const Layout = ({ page, title, children, ...frame }: LayoutProps) => (
  <html lang="fr">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="color-scheme" content="light dark" />
      <meta name="referrer" content="no-referrer" />
      <meta
        httpEquiv="Content-Security-Policy"
        content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
      />
      <title>{`${title} · chatgpt-mod Docs`}</title>
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="stylesheet" href="/site.css" />
      <script src="/client.js" />
    </head>
    <body>
      <Header section={frame.section} />
      <div className="shell">
        <Rail {...frame} />
        <main id="contenu" tabIndex={-1} className={page === undefined ? "landing" : "reading"}>
          <div className="column">
            {children}
            <footer>
              <a href="/">chatgpt-mod Docs</a>
              <a href="/roadmap/">Feuille de route</a>
            </footer>
          </div>
          {page !== undefined && <Toc page={page} />}
        </main>
      </div>
    </body>
  </html>
)
