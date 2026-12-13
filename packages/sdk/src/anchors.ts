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

export interface MessageActionProps {
  readonly messageId: string
  readonly chatId: string | null
  readonly turnId: string | null
  readonly role: "user" | "assistant"
}

/**
 * Anchors known to the SDK. Support depends on the Codex build: mounting on an anchor the
 * adapter cannot resolve returns { _tag: "Unsupported" } and logs a diagnostic. Anchors with
 * props are rendered once per instance (one per project row, one per message…).
 */
export const Anchors = {
  App: {
    /** Floating layer above the whole window (panels, previews). */
    Overlay: anchor("app.overlay"),
  },
  Window: {
    /** Trailing controls of the screen's title bar, the header of the chat or page shown. */
    TitleBar: anchor("window.title-bar"),
    /** Trailing side of the window's caption bar (top strip, before the system window buttons). */
    CaptionBar: anchor("window.caption-bar"),
  },
  Sidebar: {
    /** Above the list of projects. */
    ProjectsHeader: anchor("sidebar.projects-header"),
    /** Trailing side of each project row. */
    ProjectRow: anchor<{ readonly projectId: string }>("sidebar.project-row"),
  },
  Composer: {
    /** Full-width block above the current thread's native composer. */
    Above: anchor("composer.above"),
    /** Next to the composer's leading buttons (attachments, permissions). */
    Toolbar: anchor("composer.toolbar"),
  },
  Message: {
    /** End of the action bar under each message (copy, rate…). */
    Actions: anchor<MessageActionProps>("message.actions"),
  },
  Settings: {
    /**
     * The plugin's page in "Mods", added to the official Settings: listed by plugin name and
     * mounted only while the user has it open (docs/adr/0031).
     */
    Section: anchor("settings.section"),
  },
} as const
