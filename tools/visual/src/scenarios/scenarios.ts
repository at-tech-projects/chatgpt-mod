import { GALLERY_TAB_IDS } from "@chatgpt-mod/preview/gallery"
import { Effect, FileSystem, Path, Schema } from "effect"

export class VisualRegression extends Schema.TaggedError<
  VisualRegression,
  { readonly brand: unique symbol }
>()("VisualRegression", { message: Schema.String }) {}

const themes = ["dark", "light"] as const

export type Scenario = {
  readonly name: string
  readonly theme: (typeof themes)[number]
} & (
  | { readonly tab: string; readonly action?: string; readonly plugin?: never }
  | {
      readonly plugin: {
        readonly name: string
        readonly entry: string
        /** Folder of the plugin under `plugins/` or `plugins/examples/`. */
        readonly folder: string
      }
    }
)

/** Every gallery tab in both themes, plus the open states of the floating layers. */
const gallery: ReadonlyArray<Scenario> = [
  ...themes.flatMap((theme) =>
    GALLERY_TAB_IDS.map((tab) => ({ name: `${tab}-${theme}`, tab, theme })),
  ),
  {
    name: "menu-open-dark",
    tab: "overlays",
    theme: "dark",
    action: 'document.querySelector("button[aria-haspopup=menu]").click()',
  },
  {
    name: "select-open-light",
    tab: "forms",
    theme: "light",
    action: 'document.querySelector("[role=combobox]").click()',
  },
  {
    name: "tooltip-dark",
    tab: "buttons",
    theme: "dark",
    action: 'document.querySelector(".cgm-button[data-uniform]").focus()',
  },
]

const patterns = [
  "plugins/*/test/*.visual.ts",
  "plugins/*/test/visual/*.visual.ts",
  "plugins/examples/*/test/*.visual.ts",
  "plugins/examples/*/test/visual/*.visual.ts",
]

// Sort by the legacy path so moving one entry does not reorder it among its siblings.
const legacyPath = (file: string) => file.replace(/([/\\]test)[/\\]visual([/\\][^/\\]+)$/u, "$1$2")

/** Only repository test entries, never the plugins installed on the user's machine. */
export const selectScenarios = (repo: string, only?: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const cwd = yield* fs.realPath(repo)
    const files = yield* Effect.try({
      try: () =>
        patterns
          .flatMap((pattern) =>
            Array.from(new Bun.Glob(pattern).scanSync({ cwd, onlyFiles: false })),
          )
          .map((file) => ({ file, order: legacyPath(file) }))
          .toSorted((a, b) => {
            if (a.order === b.order) return 0
            return a.order < b.order ? -1 : 1
          }),
      catch: (cause) => new VisualRegression({ message: String(cause) }),
    })
    const scenarios = [...gallery]
    const names = new Set<string>()
    for (const { file, order } of files) {
      const entry = path.join(cwd, file)
      const { type } = yield* fs.lstat(entry)
      if (type === "SymbolicLink") {
        return yield* new VisualRegression({ message: `linked visual entry: ${file}` })
      }
      if (type !== "File") continue
      if (path.relative(entry, yield* fs.realPath(entry)) !== "") {
        return yield* new VisualRegression({ message: `linked visual entry: ${file}` })
      }
      const folder = path.basename(path.dirname(path.dirname(order)))
      const name = `plugin-${folder}-${path.basename(file, ".visual.ts")}`
      if (names.has(name.toLowerCase())) {
        return yield* new VisualRegression({ message: `duplicate visual scenario: ${name}` })
      }
      names.add(name.toLowerCase())
      const plugin = { name, entry, folder }
      for (const theme of themes) scenarios.push({ name: `${name}-${theme}`, theme, plugin })
    }
    if (only === undefined) return scenarios
    const selected = scenarios.filter((item) => item.name.includes(only))
    if (only.trim() === "" || selected.length === 0) {
      return yield* new VisualRegression({ message: `no visual scenario matching --only ${only}` })
    }
    return selected
  })
