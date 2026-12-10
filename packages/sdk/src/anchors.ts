/**
 * A named place in the Codex UI where a plugin can mount a React component. The core adapter
 * resolves it for the running Codex build; plugins never see the underlying DOM.
 */
export interface Anchor<Props extends object = object> {
  readonly id: string
  /** Type-level only: the props the core passes to components mounted here. */
  readonly _Props?: (props: Props) => void
}

const anchor = <Props extends object = object>(id: string): Anchor<Props> => ({ id })

/**
 * Anchors known to the SDK. Support depends on the Codex build: mounting on an anchor the
 * adapter cannot resolve returns { _tag: "Unsupported" } and logs a diagnostic.
 */
export const Anchors = {
  App: {
    /** Floating layer above the whole window (panels, previews). */
    Overlay: anchor("app.overlay"),
  },
  Window: {
    TitleBar: anchor("window.title-bar"),
  },
  Sidebar: {
    /** Above the list of projects. */
    ProjectsHeader: anchor("sidebar.projects-header"),
    ProjectRow: anchor<{ readonly projectId: string }>("sidebar.project-row"),
  },
  Composer: {
    Toolbar: anchor("composer.toolbar"),
  },
  Message: {
    Actions: anchor<{ readonly messageId: string }>("message.actions"),
  },
  Settings: {
    /** A section added to the official Settings page. */
    Section: anchor("settings.section"),
  },
} as const
