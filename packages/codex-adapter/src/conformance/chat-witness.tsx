import {
  type AnchorProps,
  Anchors,
  type PluginContext,
  type SessionSurfaces,
  type SessionSurfaceProps,
  type Slots,
} from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import type { BuildProfile } from "../profiles.ts"
import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"
import type { Witness } from "./behavior.ts"

interface ChatTarget {
  readonly doc: Document
  readonly profile: BuildProfile
  readonly slots: Slots["Service"]
  readonly surfaces: SessionSurfaces["Service"]
  readonly chatId: string
  readonly messageId?: string
}

const MESSAGE = '[data-response-update-host="local"][data-response-update-item]'
const anchor = Anchors.Message.Actions.id
const HOST = `[${SURFACE_ATTRIBUTES.anchor}="${anchor}"]`
const BUTTON = "button[data-chatgpt-mod-witness-action]"
const SURFACE = '[data-chatgpt-mod-surface="agent"]'
const VIEW = "[data-chatgpt-mod-witness-view]"
const owner = { id: "chat-witness", name: "Chat witness" }

const active = ({ profile, doc, chatId }: ChatTarget) => profile.activeChat(doc) === chatId

const visible = (element: HTMLElement) =>
  element.isConnected &&
  element.closest("[hidden]") === null &&
  element.checkVisibility({ visibilityProperty: true })

const waitForRender = (ready: () => boolean) =>
  Effect.gen(function* () {
    for (let poll = 0; poll < 30 && !ready(); poll += 1) yield* Effect.sleep("20 millis")
  })

// Bind M to native markup before asking the candidate anchor to mount anything.
const initialMessage = ({ doc, chatId, messageId }: ChatTarget) => {
  for (const element of doc.querySelectorAll<HTMLElement>(MESSAGE)) {
    const { responseUpdateThread, responseUpdateItem: id } = element.dataset
    if (
      responseUpdateThread !== chatId ||
      id === undefined ||
      id.trim() === "" ||
      !visible(element)
    )
      continue
    if (messageId === undefined || messageId === id) return { element, id }
  }
  return null
}

const messageAction = (id: string) => {
  const buttons = new WeakMap<HTMLButtonElement, AnchorProps>()
  let actions = 0
  const Action = (props: AnchorProps) =>
    props["messageId"] === id ? (
      <button
        type="button"
        data-chatgpt-mod-witness-action=""
        ref={(button) => {
          if (button) buttons.set(button, props)
        }}
        onClick={(event) => {
          event.stopPropagation()
          actions += 1
        }}
      >
        Test
      </button>
    ) : null
  return { Action, buttons, count: () => actions }
}

const messageButton = (element: HTMLElement) => {
  const candidates = element.querySelectorAll<HTMLButtonElement>(`${HOST} ${BUTTON}`)
  const button = candidates[0]
  if (candidates.length !== 1 || button?.closest(MESSAGE) !== element) return null
  return visible(button) && button.closest("[inert]") === null ? button : null
}

const matchesMessage = (element: HTMLElement, id: string, props?: AnchorProps) =>
  element.dataset["responseUpdateItem"] === id &&
  props?.["messageId"] === id &&
  props["role"] === "assistant"

const observeMessage = (target: ChatTarget) =>
  Effect.gen(function* () {
    const { doc, slots, chatId } = target
    const initial = initialMessage(target)
    if (!initial || doc.querySelector(`${HOST}, ${BUTTON}`)) return null
    const { element, id } = initial
    const { Action, buttons, count } = messageAction(id)
    const sample = yield* Effect.scoped(
      Effect.gen(function* () {
        const mount = yield* slots.mount(anchor, Action, owner)
        if (mount._tag === "Mounted") yield* waitForRender(() => doc.querySelector(BUTTON) !== null)
        const button = messageButton(element)
        const props = button ? buttons.get(button) : undefined
        const chat =
          active(target) &&
          element.dataset["responseUpdateThread"] === chatId &&
          props?.["chatId"] === chatId
        const same = matchesMessage(element, id, props)
        const hosts = element.querySelectorAll(HOST).length
        const before = count()
        if (chat && same && hosts === 1) button?.click()
        return { chat, same, hosts, actions: [before, count()] }
      }),
    )
    return {
      chat: sample.chat && active(target) ? "A" : "other",
      id: sample.same ? "M" : "other",
      hosts: sample.hosts,
      actions: sample.actions,
      remaining: doc.querySelectorAll(HOST).length,
    } as const
  })

const occupied = ({ doc, surfaces }: ChatTarget) => {
  const { owner: claim, status } = surfaces.current.get()
  return (
    claim !== null ||
    status === "replaced" ||
    status === "error" ||
    doc.querySelector(`${SURFACE}, [data-chatgpt-mod-native-surface], ${VIEW}`) !== null
  )
}

const agentTrace = (target: ChatTarget, editor: HTMLElement) => {
  const views: number[] = []
  const nativeVisible: boolean[] = []
  let sameChat = true
  const sample = (replaced = false) => {
    const nodes = [...target.doc.querySelectorAll<HTMLElement>(VIEW)]
    sameChat &&=
      active(target) && nodes.every((node) => node.dataset["chatgptModWitnessView"] === "A")
    views.push(
      replaced
        ? nodes.filter((node) => node.closest(SURFACE) !== null && visible(node)).length
        : nodes.length,
    )
    nativeVisible.push(visible(editor))
  }
  return {
    sample,
    result: () => ({ chat: sameChat ? "A" : "other", views, nativeVisible }) as const,
  }
}

const observeAgent = (target: ChatTarget) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { doc, profile, surfaces, chatId } = target
      const editors = doc.querySelectorAll<HTMLElement>(profile.composer.editor)
      const editor = editors[0]
      if (
        editors.length !== 1 ||
        !editor ||
        !visible(editor) ||
        !active(target) ||
        occupied(target)
      )
        return null
      const plugin: PluginContext["Service"] = { ...owner, publish: () => Effect.void }
      const View = (props: SessionSurfaceProps) => (
        <div data-chatgpt-mod-witness-view={props.chatId === chatId ? "A" : "other"}>Test</div>
      )
      const trace = agentTrace(target, editor)
      trace.sample()
      const registration = yield* surfaces.register("agent", plugin, View)
      if (occupied(target) || !active(target)) return null
      const enabled =
        registration._tag === "Supported"
          ? yield* surfaces.setEnabled("agent", plugin, chatId, true)
          : registration
      if (enabled._tag === "Supported") yield* waitForRender(() => doc.querySelector(VIEW) !== null)
      trace.sample(true)
      if (enabled._tag === "Supported") yield* surfaces.setEnabled("agent", plugin, chatId, false)
      // Observe disable before scoped unregistration can repair a failed restoration.
      trace.sample()
      return trace.result()
    }),
  )

/** Opt-in only. The isolated driver supplies A independently of the foreground chat. */
export const observeChatWitness = (target: ChatTarget): Effect.Effect<Witness> =>
  Effect.gen(function* () {
    if (!target.chatId.trim() || !active(target)) return { source: "observed" } as const
    if (occupied(target)) return { source: "observed", testChat: "A" } as const
    const message = yield* observeMessage(target)
    const agent = yield* observeAgent(target)
    return {
      source: "observed",
      testChat: "A",
      ...(message === null ? {} : { message }),
      ...(agent === null ? {} : { agent }),
    } as const
  })
