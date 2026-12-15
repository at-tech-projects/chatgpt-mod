import type { MenuTarget, MenuTargetKind, SessionSurfaceName } from "@chatgpt-mod/sdk"
import type { IconButtonProps } from "@chatgpt-mod/ui"

import type { FidelityProfile } from "./fidelity/types.ts"
import { codex26_1201 } from "./profiles/26-1201/index.ts"
import { codex26_1209 } from "./profiles/26-1209/index.ts"
import type { LocalGuard } from "./sessions/guard-config.ts"
import type { ThemeProfile } from "./theme/profile.ts"

/** Placement of one anchor instance: inserted into `parent` before `before` (null = append). */
export interface AnchorTarget {
  /** Identifies the instance (project id, message id…); "" for single anchors. */
  readonly key: string
  readonly parent: Element
  readonly before: Node | null
  /** Props passed to the components mounted on this instance. */
  readonly props: Readonly<Record<string, unknown>>
}

/** Current instances of an anchor on the page (empty when it is not on screen). */
export type AnchorResolver = (doc: Document) => ReadonlyArray<AnchorTarget>

/** Envelope fields of the messages exchanged between the app page and its main process. */
interface TrafficProfile {
  /** Builds using the local UI client instead of the legacy mcp-request envelope. */
  readonly client?: { readonly module: string; readonly factory: string }
  /** Host id of the local app-server connection. */
  readonly hostId: string
  /** IPC channel carrying page → main messages (intercepted through the preload). */
  readonly outgoingChannel: string
  /** Window event the page dispatches after sending a message (detail = message). */
  readonly outgoingEvent: string
  /** Function sending a page → main message, or null when this build has none. */
  readonly sender: (view: Window) => ((message: unknown) => Promise<unknown>) | null
  /** Page → main message answering a server request (approvals), sent with `sender`. */
  readonly response: (reply: {
    readonly id: string | number
    readonly threadId: string
    readonly result: unknown
  }) => unknown
}

/** An RPC call that carries what the user typed. */
export interface PromptCall {
  readonly method: string
  /** Prompt text and target chat (null = new chat), or undefined when args do not match. */
  readonly read: (
    args: ReadonlyArray<unknown>,
  ) =>
    | { readonly text: string; readonly chatId: string | null; readonly attachments: number }
    | undefined
  /** Args with the prompt text replaced. */
  readonly write: (args: ReadonlyArray<unknown>, text: string) => ReadonlyArray<unknown>
}

/** The new-chat screen: its composer, what it would start and its two ways to send. */
export interface NewChatProfile {
  /** Composer root of the new-chat screen on display, or null (thread composers excluded). */
  readonly root: (doc: Document) => HTMLElement | null
  /** Rich editor inside that root. */
  readonly editor: string
  /** Folder (local projects only) and model the screen would start a chat with. */
  readonly target: (root: HTMLElement) => {
    readonly cwd: string | null
    readonly model: string | null
  }
  /** Event emitter the editor's keyboard shortcuts send through, or null. */
  readonly submitEmitter: (root: HTMLElement) => object | null
  /** Name of the emitter event that sends the draft. */
  readonly submitEvent: string
  /** The send button of that root (not the voice, dictation or model buttons). */
  readonly isSendButton: (button: Element, root: HTMLElement) => boolean
}

/** First-run state of a fresh Codex home: seed files that skip the onboarding questionnaire. */
export interface OnboardingProfile {
  /** File name in the Codex home → content. */
  readonly files: Readonly<Record<string, string>>
}

interface RpcProfile {
  readonly prompts: ReadonlyArray<PromptCall>
  /** Call carrying app-server requests: args = [method, params, options]. */
  readonly request: string
  /** Requests from the server (approvals) found in a call the main process makes to the page. */
  readonly serverRequests: (args: ReadonlyArray<unknown>) => ReadonlyArray<ServerRequest>
}

/** A request from the app-server to the client (JSON-RPC). */
export interface ServerRequest {
  readonly id: string | number
  readonly method: string
  readonly params?: unknown
}

export interface SettingsPageProfile {
  /** Scroll container of the Settings navigation (our group is appended to it). */
  readonly nav: string
  /** A native navigation entry (its classes style ours; clicking one closes our page). */
  readonly navItem: string
  /** Classes added by the app to the selected navigation entry. */
  readonly selectedClasses: ReadonlyArray<string>
  /** Content panel of the Settings page (our page replaces its children while open). */
  readonly panel: string
  /** Classes of the native page title and of its content column. */
  readonly titleClass: string
  readonly columnClass: string
}

export interface SidebarProjectInfo {
  readonly id: string
  readonly name: string
  readonly chatIds: ReadonlyArray<string>
}

/** Where the app's own React lives and how its components, icons and screens are reached. */
export interface ReactProfile {
  /** Export of a page module script holding the bundler's require (its `c` is the cache). */
  readonly runtimeExport: string
  /** An element always rendered inside the app's router and providers (contexts are read there). */
  readonly contextElement: string
  /** A component is the nearest one above `selector` whose props have every name in `props`. */
  readonly components: Readonly<
    Record<
      "button" | "tooltip",
      { readonly selector: string; readonly props: ReadonlyArray<string> }
    >
  >
  readonly routes: {
    readonly home: string
    readonly settings: string
    readonly localChat: (chatId: string) => string | null
    readonly isSource: (path: string, chatId: string, scope: string) => boolean
  }
  /** Module id of the icon library and, for each kit icon name, the app's icon name. */
  readonly icons: { readonly module: string; readonly names: Readonly<Record<string, string>> }
}

/** Anchors the conformance probe expects, by screen. */
export interface ConformanceProfile {
  /** Must resolve on the home screen. */
  readonly home: ReadonlyArray<string>
  /** Depend on the user's data (projects): reported as degraded when absent. */
  readonly optional: ReadonlyArray<string>
  /** Must resolve on the core's Mods page of the Settings. */
  readonly settings: ReadonlyArray<string>
  /** Not checked, with the reason. */
  readonly contextual: Readonly<Record<string, string>>
  /** Read-only app-server request sent to prove both traffic directions decode. */
  readonly request: string
}

/** How the app's tabs and main navigation are reached (docs/adr/0022). */
export interface TabsProfile {
  /** Hint module id and panel id of the app's tab panel controller (found by shape). */
  readonly controller: { readonly module: string; readonly panel: string }
  /** Use the legacy plugin storage key or share the ordinary right-hand split. */
  readonly paneWidth: "stored" | "native"
  /** Hint module id of the tab type registry, and a tab kind the app always registers. */
  readonly registry: { readonly module: string; readonly probeKind: string }
  /** An element of the main view: the chat's scope is the nearest store context above it. */
  readonly scopeElement: string
  /** Key of the scope's value identifying the chat (proves the context is a chat scope). */
  readonly scopeKey: string
  /** Keys of the scope's value giving a chat identity stable across restarts, tried in order. */
  readonly identityKeys: ReadonlyArray<string>
  /** Element and attribute telling the layout of the tab panel, and the full view value. */
  readonly layout: { readonly selector: string; readonly attribute: string; readonly full: string }
  /** Button switching the tab panel between split and full view. */
  readonly layoutToggle: string
  /** A tab of the strip, and the attribute holding its id (its text is the title). */
  readonly tabTitle: { readonly selector: string; readonly idAttribute: string }
  readonly navigation: {
    /** A destination always in the main navigation: its list receives the plugin entries. */
    readonly anchor: string
    /** The app's destinations in that list; plugin entries follow the last one. */
    readonly destination: string
    /** Kit button props matching the app's navigation entries. */
    readonly button: Pick<IconButtonProps, "color" | "variant" | "size" | "iconSize" | "pill">
  }
}

/** An entry of a native menu (built by the page or by the main process). */
export interface NativeEntry {
  readonly id: string
  readonly label: string
  readonly icon?: string
  readonly enabled: boolean
  readonly separator?: boolean
  readonly submenu?: ReadonlyArray<NativeEntry>
}

/** How plugin entries reach a kind of menu: rendered by the page in React, native menus the
 * page asks the main process for, or menus the main process builds itself. */
export type MenuPath = "react" | "page" | "main"

/** Context menus of a build (docs/adr/0020). */
export interface MenuProfile {
  /** Targets under the element the user right-clicked, innermost first. */
  readonly targets: (element: Element, doc: Document) => ReadonlyArray<MenuTarget>
  /** Targets of a button that opens a context menu (row "more" buttons), or null. */
  readonly menuButton: (element: Element) => ReadonlyArray<MenuTarget> | null
  readonly react: {
    /** Menu contents rendered by the page (roots and submenus). */
    readonly content: string
    readonly isRoot: (content: Element, doc: Document) => boolean
    /** Classes of the page's menu parts, read from an open menu ("" when absent). */
    readonly classes: (
      content: Element,
    ) => Readonly<Record<"item" | "row" | "iconSlot" | "icon" | "label" | "separator", string>>
  }
  /** Native menus the page builds and the main process shows (intercepted in the preload). */
  readonly page: {
    readonly channel: string
    readonly available: (view: Window) => boolean
    readonly toItems: (entries: ReadonlyArray<NativeEntry>) => ReadonlyArray<unknown>
    /** Id of the chosen item in the main process reply, or null. */
    readonly chosen: (reply: unknown) => string | null
    /** The reply meaning "nothing chosen" (sent back when a plugin entry was chosen). */
    readonly nothing: unknown
  }
  readonly paths: Readonly<Record<MenuTargetKind, ReadonlyArray<MenuPath>>>
  /** An element whose right click opens a menu rendered by the page (conformance), "" if none. */
  readonly probe: string
}

/** What a build lets sessions do, beyond what the shared app-server calls already allow. */
interface SessionProfile {
  /**
   * The session-local guard this build was verified with on the window's platform. It scopes a
   * plugin's worktree access to its own sessions in this window. The adapter asks only for a build
   * selected by an exact version match and answers restrictively otherwise (no window, another
   * platform, any doubt: null).
   */
  readonly localGuard: (
    view: { readonly navigator: { readonly platform: string } } | null,
  ) => LocalGuard | null
}

/** Everything the adapter knows about one family of Codex builds. */
export interface BuildProfile {
  /** Codex app versions (app.getVersion()) this profile was verified against. */
  readonly name: string
  /**
   * Entry file of the profile, named in conformance reports. A derived profile names its own
   * entry file and takes the fields it does not override from the profile it extends.
   */
  readonly source: string
  readonly matches: (appVersion: string) => boolean
  readonly theme: ThemeProfile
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
  /** Inline style of the element hosting an anchor's components, by anchor id. */
  readonly hostStyles: Readonly<Record<string, string>>
  /** Attributes whose changes must refresh anchors and state (besides added/removed nodes). */
  readonly watchedAttributes: ReadonlyArray<string>
  readonly composer: { readonly editor: string }
  /** Builds whose new-chat screen is known: plugins can hold its send (Composer.claimNewChat). */
  readonly newChat?: NewChatProfile
  /**
   * Onboarding state recorded for this build family. Only the newest family's state, exposed by
   * src/onboarding.ts, is written to a disposable test profile, whatever the installed build.
   */
  readonly onboarding?: OnboardingProfile
  /** Exclusive targets must prove their identity independently of the active chat signal. */
  readonly sessionSurfaces: Readonly<
    Partial<Record<SessionSurfaceName, (doc: Document, chatId: string) => HTMLElement | null>>
  >
  readonly sessions: SessionProfile
  /** Projects listed in the sidebar, with the ids of the chats shown under each. */
  readonly sidebarProjects: (doc: Document) => ReadonlyArray<SidebarProjectInfo>
  /** Chat shown in the window, or null. */
  readonly activeChat: (doc: Document) => string | null
  /** The sidebar lists this chat (an app-server thread id). */
  readonly chatListed: (doc: Document, chatId: string) => boolean
  readonly traffic: TrafficProfile
  readonly rpc: RpcProfile
  readonly settingsPage: SettingsPageProfile
  readonly react: ReactProfile
  readonly tabs: TabsProfile
  readonly conformance: ConformanceProfile
  readonly fidelity: FidelityProfile
  readonly menus: MenuProfile
}

/**
 * Newest family first. Keep the historical fallback for unknown builds, with exclusive surfaces
 * disabled. A newer family that knows its onboarding state also becomes the seed of
 * src/onboarding.ts (docs/adr/0042).
 */
const PROFILES: ReadonlyArray<BuildProfile> = [codex26_1209, codex26_1201]

export const selectProfile = (appVersion: string) => {
  const exact = PROFILES.find((profile) => profile.matches(appVersion))
  return { profile: exact ?? codex26_1201, exact: exact !== undefined }
}

const topLevel = (doc: Document, project: string, container: string) =>
  [...doc.querySelectorAll(project)].filter(
    (element) => element.parentElement?.closest(container) === null,
  )

export const topLevelProjects = (doc: Document, profile: BuildProfile) =>
  topLevel(doc, profile.sidebar.project, profile.sidebar.container)
