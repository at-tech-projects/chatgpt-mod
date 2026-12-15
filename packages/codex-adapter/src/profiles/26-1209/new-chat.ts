import { fiberOf } from "../../codex-react/fiber.ts"
import { isObject, prop } from "../../codex-react/reflect.ts"
import type { AnchorResolver, NewChatProfile } from "../../profiles.ts"
import { localFolder } from "../../sessions/protection.ts"
import { SURFACE_ATTRIBUTES } from "../../surfaces/attributes.ts"

/** Codex 26.1209 new-chat screen (inspected on 2026-12-13). Thread composers stay mounted, hidden. */
const ROOT = '[data-codex-composer-root][data-composer-placement="home"]'
const EDITOR = '[contenteditable="true"][data-codex-composer]'
const SETUP_ROW =
  '[data-composer-rail][data-composer-rail-placement="above"] [data-composer-utility-bar-scroll-area] > div'
const PROJECT = '[data-composer-navigation-target="workspace-project"]'
const TRAILING = '[data-composer-trailing-controls="true"]'
const MODEL = "[data-selected-reasoning-effort]"
const OTHER_BUTTONS =
  "[data-composer-voice-start], [data-dictation-button], [data-composer-navigation-target]"
const HOST = `[${SURFACE_ATTRIBUTES.anchor}]`

const visible = (node: HTMLElement) =>
  node.closest("[hidden]") === null && node.checkVisibility({ visibilityProperty: true })

const only = (root: ParentNode, selector: string) => {
  const nodes = root.querySelectorAll<HTMLElement>(selector)
  return nodes.length === 1 ? (nodes[0] ?? null) : null
}

function* fibersAbove(element: Element, depth: number) {
  let fiber = fiberOf(element)
  for (let level = 0; isObject(fiber) && level < depth; level += 1) {
    yield fiber
    fiber = prop(fiber, "return")
  }
}

/** Props of the nearest fiber above `element` that pass `test`. */
const propsAbove = (element: Element, depth: number, test: (props: object) => boolean) => {
  for (const fiber of fibersAbove(element, depth)) {
    const props = prop(fiber, "memoizedProps")
    if (isObject(props) && test(props)) return props
  }
  return null
}

const text = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value : null)

const root = (doc: Document) => {
  const roots = [...doc.querySelectorAll<HTMLElement>(ROOT)].filter(visible)
  return roots.length === 1 ? (roots[0] ?? null) : null
}

/** The project picker knows the folder a local chat starts in, and on which host. */
const projectFolder = (screen: HTMLElement) => {
  const picker = only(screen, PROJECT)
  if (picker === null) return null
  const props = propsAbove(picker, 60, (item) => "worktreeEnvironmentWorkspaceRoot" in item)
  if (prop(props, "worktreeEnvironmentHostId") !== "local") return null
  const cwd = text(prop(props, "worktreeEnvironmentWorkspaceRoot"))
  // A local absolute folder on Windows or macOS. The window's guard checks its platform's form.
  return cwd !== null && localFolder.test(cwd) ? cwd : null
}

/** The model picker keeps the model it shows in its label candidate. */
const chosenModel = (screen: HTMLElement) => {
  const picker = only(screen, MODEL)
  if (picker === null) return null
  const props = propsAbove(picker, 30, (item) => isObject(prop(item, "selectedLabelCandidate")))
  return text(prop(prop(props, "selectedLabelCandidate"), "model"))
}

/** The editor is rendered by ProseMirror: its controller is on the React element around it. */
const submitEmitter = (screen: HTMLElement) => {
  const editor = only(screen, EDITOR)
  let host: Element | null = editor
  while (host !== null && fiberOf(host) === undefined && screen.contains(host))
    host = host.parentElement
  if (host === null || !screen.contains(host)) return null
  const props = propsAbove(host, 12, (item) => isObject(prop(item, "composerController")))
  const emitter = prop(prop(props, "composerController"), "eventEmitter")
  return isObject(emitter) && typeof prop(emitter, "emit") === "function" ? emitter : null
}

/** The send button morphs from the voice button; only the send form previews a follow-up. */
const isSendButton = (button: Element, screen: HTMLElement) => {
  const trailing = button.closest(TRAILING)
  if (trailing === null || !screen.contains(trailing) || button.matches(OTHER_BUTTONS)) return false
  const props = propsAbove(button, 10, (item) => "supportsMorphing" in item)
  return props !== null && "onPreviewClick" in props
}

export const newChat26_1209: NewChatProfile = {
  root,
  editor: EDITOR,
  target: (screen) => ({ cwd: projectFolder(screen), model: chosenModel(screen) }),
  submitEmitter,
  submitEvent: "submit",
  isSendButton,
}

/** After the project picker of the settings row, before the native element that follows it. */
export const newChatSetup: AnchorResolver = (doc) => {
  const screen = root(doc)
  const row = screen === null ? null : only(screen, SETUP_ROW)
  if (screen === null || row === null) return []
  const natives = [...row.children].filter((child) => !child.matches(HOST))
  const project = natives.findIndex(
    (child) => child.matches(PROJECT) || child.querySelector(PROJECT) !== null,
  )
  const before = project === -1 ? (natives.at(-1) ?? null) : (natives[project + 1] ?? null)
  return [{ key: "", parent: row, before, props: { cwd: projectFolder(screen) } }]
}
