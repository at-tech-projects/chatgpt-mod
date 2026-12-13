import { Effect } from "effect"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"

import {
  type AgentSettings,
  type AgentSettingsPatch,
  type AgentState,
  type AppServer,
  AppServerError,
  type Chat,
  type Composer,
  type ConversationSnapshot,
  type Loadable,
  type ModelInfo,
  type NewChatHandler,
  type NewChatSubmission,
  type Notice,
  type Notifications,
  type Panels,
  type Project,
  type PromptTransform,
  type RegisteredPanel,
  type Tabs,
  type Writable,
  writable,
} from "../index.ts"

const SIMULATED_FOLDER = "/virtual/project"

/** The new-chat screen of the composer double: one holder at a time, as in the core. */
const fakeNewChat = (draft: Writable<string>) => {
  let holder: NewChatHandler | null = null
  const claimNewChat: Composer["Service"]["claimNewChat"] = (handler) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        if (holder !== null) return false
        holder = handler
        return true
      }),
      (taken) =>
        Effect.sync(() => {
          if (taken && holder === handler) holder = null
        }),
    ).pipe(
      Effect.map((taken) =>
        taken
          ? ({ _tag: "Supported" } as const)
          : ({ _tag: "Unsupported", reason: "Another plugin holds the new chat" } as const),
      ),
    )
  /**
   * Sends the draft from the new-chat screen: "codex" when no plugin holds it (Codex would start
   * its own chat), otherwise whether the holder took it. A taken message clears the draft.
   */
  const sendNewChat = async (target?: Omit<NewChatSubmission, "text">) => {
    const current = holder
    if (current === null) return "codex" as const
    const submission = { cwd: SIMULATED_FOLDER, model: null, ...target, text: draft.get() }
    const taken = await Effect.runPromise(
      current(submission).pipe(Effect.orElseSucceed(() => false)),
    )
    if (taken) draft.set("")
    return taken
  }
  return { claimNewChat, sendNewChat }
}

/**
 * Composer double: the draft is plain state; `submit` runs the registered prompt transforms and
 * `sendNewChat` sends from the new-chat screen as the core does.
 */
export const fakeComposer = () => {
  const draft = writable("")
  const transforms: Array<PromptTransform> = []
  const { claimNewChat, sendNewChat } = fakeNewChat(draft)
  const service: Composer["Service"] = {
    draft,
    setDraft: (text) =>
      Effect.sync(() => {
        draft.set(text)
        return true
      }),
    insert: (text) =>
      Effect.sync(() => {
        draft.set(draft.get() + text)
        return true
      }),
    transformPrompts: (transform) =>
      Effect.acquireRelease(
        Effect.sync(() => transforms.push(transform)),
        () => Effect.sync(() => transforms.splice(transforms.indexOf(transform), 1)),
      ).pipe(Effect.as({ _tag: "Supported" } as const)),
    claimNewChat,
  }
  /** The text that would be sent for `text`, after every transform. */
  const submit = (text: string, chatId: string | null = null) =>
    Effect.runPromise(
      Effect.reduce(
        transforms,
        () => text,
        (current: string, transform) => {
          const result = transform({ text: current, chatId })
          return typeof result === "string" ? Effect.succeed(result) : result
        },
      ),
    )
  return { service, draft, submit, sendNewChat }
}

/**
 * Composer controls: the draft, `submit(text)` for the prompt after transforms, and
 * `sendNewChat` to send the draft from the new-chat screen (inside act()).
 */
export const composerControls = ({
  draft,
  submit,
  sendNewChat,
}: ReturnType<typeof fakeComposer>) => ({
  draft,
  submit,
  sendNewChat: async (
    ...args: Parameters<typeof sendNewChat>
  ): Promise<Awaited<ReturnType<typeof sendNewChat>>> => {
    let sent: Awaited<ReturnType<typeof sendNewChat>> = "codex"
    await act(async () => {
      sent = await sendNewChat(...args)
    })
    return sent
  },
})

export const fakeConversation = () =>
  writable<ConversationSnapshot>({ chatId: null, running: false, lastTurn: null, items: [] })

export const fakeWorkspace = () => ({
  projects: writable<Loadable<ReadonlyArray<Project>>>({ status: "ready", value: [] }),
  chats: writable<Loadable<ReadonlyArray<Chat>>>({ status: "ready", value: [] }),
  refresh: Effect.void,
})

/** Agent settings double: `updates` records what plugins asked for, applied to the state. */
export const fakeAgentSettings = () => {
  const current = writable<AgentState>({ chatId: null, settings: null })
  const models = writable<ReadonlyArray<ModelInfo>>([])
  const updates: Array<AgentSettingsPatch> = []
  const service: AgentSettings["Service"] = {
    current,
    models,
    update: (patch) =>
      Effect.sync(() => {
        updates.push(patch)
        const state = current.get()
        if (state.settings !== null)
          current.set({ ...state, settings: { ...state.settings, ...patch } })
      }),
  }
  return { service, current, models, updates }
}

/** App-server double answering from `handlers` (method → result); others fail. */
export const fakeAppServer = (
  handlers: Readonly<Record<string, (params: unknown) => unknown>>,
): AppServer["Service"] => ({
  request: (method, params) => {
    const handler = handlers[method]
    return handler === undefined
      ? Effect.fail(new AppServerError({ method, message: "not handled by the test" }))
      : Effect.sync(() => handler(params))
  },
  notifications: () => Effect.void,
  interceptRequests: () => Effect.succeed({ _tag: "Supported" } as const),
})

/** What panels need from the tabs double: opening the "tab" placement, closing on unregister. */
interface PanelTabs {
  readonly service: Tabs["Service"]
  readonly forget: (key: string) => void
}

/** Renders a panel into a new element of `root`; returns what removes it. */
const showPanel = (root: HTMLElement, key: string, panel: RegisteredPanel) => {
  const element = document.createElement("aside")
  element.dataset["panel"] = key
  root.append(element)
  const reactRoot = createRoot(element)
  reactRoot.render(createElement(panel.component, {}))
  return () => {
    reactRoot.unmount()
    element.remove()
  }
}

/**
 * Panels rendered into elements of `root` (data-panel="<plugin>/<panel>"); the "tab" placement
 * goes to the tabs double. `registry` is shared with it.
 */
export const elementPanels = (
  root: HTMLElement,
  registry: Map<string, RegisteredPanel>,
  tabs: PanelTabs,
): Panels["Service"] => {
  const shown = new Map<string, () => void>()
  const opened = writable<ReadonlyArray<string>>([])
  const close = (key: string) => {
    shown.get(key)?.()
    shown.delete(key)
    opened.set(opened.get().filter((entry) => entry !== key))
  }
  return {
    register: (panel) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const key = `${panel.owner.id}/${panel.id}`
          registry.set(key, panel)
          return key
        }),
        (key) =>
          Effect.sync(() => {
            registry.delete(key)
            close(key)
            tabs.forget(key)
          }),
      ).pipe(Effect.asVoid),
    open: (plugin, id, placement) => {
      if (placement === "tab") return tabs.service.open(plugin, id)
      return Effect.sync(() => {
        const key = `${plugin}/${id}`
        const panel = registry.get(key)
        if (panel === undefined)
          return { _tag: "Unsupported", reason: `${key} is not registered` } as const
        if (shown.has(key)) return { _tag: "Supported" } as const
        shown.set(key, showPanel(root, key, panel))
        opened.set([...opened.get(), key])
        return { _tag: "Supported" } as const
      })
    },
    close: (plugin, id) =>
      Effect.sync(() => {
        close(`${plugin}/${id}`)
      }),
    opened,
  }
}

/** Notifications double: what plugins showed, in order. */
export const fakeNotifications = () => {
  const notices: Array<Notice> = []
  const service: Notifications["Service"] = {
    show: (notice) =>
      Effect.sync(() => {
        notices.push(notice)
      }),
  }
  return { service, notices }
}
