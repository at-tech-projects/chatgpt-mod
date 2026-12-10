/** Placement of an anchor host: inserted into `parent` before `before` (null = append). */
interface AnchorTarget {
  readonly parent: Element
  readonly before: Node | null
}

export type AnchorResolver = (doc: Document) => AnchorTarget | null

/** Everything the adapter knows about one family of Codex builds. */
export interface BuildProfile {
  /** Codex app versions (app.getVersion()) this profile was verified against. */
  readonly name: string
  readonly matches: (appVersion: string) => boolean
  readonly sidebar: {
    /** Any project container (projects can nest containers). */
    readonly container: string
    /** Local and cloud projects. */
    readonly project: string
    /** Attribute holding the project id ("project:<id>"). */
    readonly projectId: string
    readonly chatRow: string
  }
  /** Anchors this build supports, by Anchors id. Missing ids are reported as unsupported. */
  readonly anchors: Readonly<Record<string, AnchorResolver>>
}

const topLevel = (doc: Document, project: string, container: string) =>
  [...doc.querySelectorAll(project)].filter(
    (element) => element.parentElement?.closest(container) === null,
  )

const SIDEBAR_26_1201 = {
  container: "[data-sidebar-project-container-id]",
  project: '[data-sidebar-project-container-id^="project:"]',
  projectId: "data-sidebar-project-container-id",
  chatRow: "[data-interactive-row-button]",
}

/** Codex 26.1201.x (MSIX 26.1201.5006.0), inspected on 2026-12-10. */
const codex26_1201: BuildProfile = {
  name: "26.1201",
  matches: (appVersion) => appVersion.startsWith("26.1201."),
  sidebar: SIDEBAR_26_1201,
  anchors: {
    "app.overlay": (doc) => ({ parent: doc.body, before: null }),
    "sidebar.projects-header": (doc) => {
      const list = topLevel(doc, SIDEBAR_26_1201.project, SIDEBAR_26_1201.container)[0]
        ?.parentElement
      const parent = list?.parentElement
      return list === null || list === undefined || parent === null || parent === undefined
        ? null
        : { parent, before: list }
    },
  },
}

/** Newest first: an unknown build falls back to the first profile, with a diagnostic. */
const PROFILES: ReadonlyArray<BuildProfile> = [codex26_1201]

export const selectProfile = (appVersion: string) => {
  const exact = PROFILES.find((profile) => profile.matches(appVersion))
  return { profile: exact ?? codex26_1201, exact: exact !== undefined }
}

export const topLevelProjects = (doc: Document, profile: BuildProfile) =>
  topLevel(doc, profile.sidebar.project, profile.sidebar.container)
