import type { Page } from "../content/pages.ts"
import { Code } from "./article.tsx"
import { Diagram, Icon } from "./graphics.tsx"
import { bucket } from "./layout.tsx"

const example = `export const plugin = definePlugin({
  id: "sample-insert",
  inject: [Slots, Composer],
  config: Schema.Struct({}),
  setup: () =>
    mount(Anchors.Composer.Toolbar, Snippet).pipe(Effect.asVoid),
})`

const Intro = ({ version }: { version: string }) => (
  <div className="hero">
    <div>
      <span className="version">SDK v{version}</span>
      <h1>SDK de plugins</h1>
      <p>
        Étendez Codex avec React et TypeScript. Montez votre interface sur une ancre et utilisez les
        services du SDK pour agir dans l’application.
      </p>
      <div className="actions">
        <a className="primary" href="/sdk/plugin-api/">
          Découvrir l’API <Icon name="arrow" />
        </a>
        <a href="/plugins/">Guides utilisateur</a>
      </div>
    </div>
    <Diagram />
  </div>
)

const AgentLinks = () => (
  <>
    <h2>Pour les agents</h2>
    <a href="/llms-sdk.txt">
      <Icon name="book" />
      SDK seul
    </a>
    <a href="/llms.txt">
      <Icon name="file" />
      llms.txt
    </a>
    <a href="/llms-full.txt">
      <Icon name="book" />
      Texte intégral
    </a>
  </>
)

const Steps = ({ pages }: { pages: readonly Page[] }) => {
  const composition = pages.find((p) => p.route === "/sdk/reference/composition/")
  const testing = pages.find((p) => p.route === "/sdk/testing-plugins/")
  return (
    <div className="steps">
      <section>
        <h2>Monter un composant</h2>
        <p>
          Ce plugin place le composant <code>Snippet</code> dans la barre de saisie. Il déclare les
          services dont il a besoin avant le montage.
        </p>
        <Code language="TypeScript">{example}</Code>
        <a className="more" href="/sdk/plugin-api/">
          Voir le composant et son manifeste <Icon name="arrow" />
        </a>
      </section>
      <aside>
        <h2>Pour démarrer</h2>
        <a href="/sdk/ui-kit/">
          <Icon name="layers" />
          Choisir un composant
        </a>
        <a href="/sdk/hooks/">
          <Icon name="code" />
          Trouver une ancre
        </a>
        {testing !== undefined && (
          <a href={testing.route}>
            <Icon name="test" />
            Tester sans IA
          </a>
        )}
        <a href="/sdk/registry/">
          <Icon name="plugins" />
          Installer un plugin
        </a>
        {composition && (
          <a href={composition.route}>
            <Icon name="code" />
            Coordonner plusieurs agents
          </a>
        )}
        <AgentLinks />
      </aside>
    </div>
  )
}
export const Home = ({ pages, version }: { pages: readonly Page[]; version: string }) => {
  return (
    <>
      <Intro version={version} />
      <Steps pages={pages} />
      <section className="safety">
        <h2>Tester la délégation</h2>
        <p>
          Utilisez un simulateur sans IA pour tester les parcours du plugin. Sur les versions
          officielles, le mode strict reste bloqué tant que le serveur ne garantit pas la protection
          de la session parente.
        </p>
        <a className="more" href="/sdk/session-control/">
          Comprendre les garanties <Icon name="arrow" />
        </a>
      </section>
    </>
  )
}

export const Collection = ({ pages, plugins }: { pages: readonly Page[]; plugins: boolean }) => {
  const entries = pages.filter((p) => p.section === (plugins ? "Plugins" : "Architecture"))
  return (
    <>
      <h1>{plugins ? "Plugins officiels" : "Architecture"}</h1>
      <p>
        {plugins
          ? "Choisissez un plugin pour consulter sa prise en main, ses réglages et ses limites."
          : "Consultez les décisions, la feuille de route et les études techniques destinées aux personnes qui maintiennent le projet."}
      </p>
      {entries.length === 0 && <p>Aucun guide disponible.</p>}
      {entries.map((page, i) => {
        const first = page.guide !== undefined && page.path === page.guide + "/index.md"
        return (
          <div key={page.route} className="listing">
            {!plugins && (i === 0 || bucket(entries[i - 1] ?? page) !== bucket(page)) && (
              <h2>{bucket(page)}</h2>
            )}
            {first && <h2>{page.plugin}</h2>}
            <a href={page.route}>
              <Icon name={first ? "book" : "file"} />
              {page.title}
              <Icon name="arrow" />
            </a>
          </div>
        )
      })}
    </>
  )
}
