import {
  Anchors,
  ChatNavigation,
  Composer,
  ConversationState,
  ContextMenu,
  definePlugin,
  defineTab,
  mount,
  Notifications,
  Panels,
  PluginContext,
  registerTab,
  Sessions,
  SessionWorkflow,
  Slots,
  Storage,
  type Tab,
  Tabs,
  Trackers,
  useActiveChat,
  useNotify,
  usePanel,
  useReadable,
  useTab,
  useTabs,
  Workspace,
  Worktrees,
} from "@chatgpt-mod/sdk"
import { Effect, Schema, Semaphore } from "effect"
import { useEffect, useState } from "react"

import { agentTabId } from "./agent/focus.ts"
import { AgentScreen } from "./agent/screen.tsx"
import { registerProject } from "./project/navigation.tsx"
import { createHub, type Hub, inspectorId } from "./tracking/hub.ts"
import { setupNewChat } from "./tracking/new-chat-start.ts"
import {
  Inspector,
  NewChatSwitch,
  Overview,
  RootSummary,
  Summary,
  TrackingButton,
  Preferences,
} from "./views/index.tsx"

interface Navigation {
  hub: Hub
  inspect: Tab
  overview: Tab
  agent: Tab
}

function useOpen({ inspect, overview }: Navigation) {
  const { open } = useTabs()
  const side = usePanel(inspect)
  const list = usePanel(overview)
  const notify = useNotify()
  const show = async (tickets: boolean) => {
    const support = await open(tickets ? overview : inspect, { fullView: false })
    if (support._tag === "Supported") return
    const fallback = await (tickets ? list : side).open()
    if (fallback._tag === "Unsupported")
      notify({ tone: "warning", title: "Suivi indisponible dans cette fenêtre" })
  }
  return (tickets: boolean) => {
    void show(tickets)
  }
}

function useTicketLayout(tab: Tab) {
  const current = useTab(tab)
  const notify = useNotify()
  const toggle = async () => {
    const result = await current.open({ fullView: !current.fullView })
    if (result._tag === "Unsupported")
      notify({ tone: "warning", title: "Changement de disposition indisponible." })
  }
  return {
    full: current.fullView,
    enabled: current.isOpen,
    toggle: () => {
      void toggle()
    },
  }
}

function Screen({ mode, tabs }: { mode: "inspect" | "overview"; tabs: Navigation }) {
  const { hub } = tabs
  const id = useActiveChat()
  const records = useReadable(hub.boards)
  const entry = id === null ? undefined : records.get(id)
  const [error, setError] = useState("")
  const open = useOpen(tabs)
  const layout = useTicketLayout(tabs.overview)
  useEffect(() => {
    if (id === null || entry) return
    setError("")
    let mounted = true
    hub.launch(
      hub.open(id).pipe(
        Effect.catch(() =>
          Effect.sync(() => {
            if (mounted) setError("Impossible de retrouver le projet de cette conversation.")
          }),
        ),
      ),
    )
    return () => {
      mounted = false
    }
  }, [entry, id, hub])
  if (id === null) return <p>Ouvrez une conversation pour afficher son suivi.</p>
  if (!entry) return <p role="status">{error || "Chargement des tickets…"}</p>
  return mode === "overview" ? (
    <Overview
      layout={layout}
      dashboard
      key={id}
      board={entry.board}
      onInspect={() => {
        open(false)
      }}
    />
  ) : (
    <Inspector
      key={id}
      board={entry.board}
      onOverview={() => {
        open(true)
      }}
    />
  )
}

const headerToggle = Effect.gen(function* () {
  const { current } = yield* ConversationState
  const { id } = yield* PluginContext
  const tabs = yield* Tabs
  const panels = yield* Panels
  const notices = yield* Notifications
  const key = `${id}/${inspectorId}`
  const mutex = yield* Semaphore.make(1)
  // A second click can arrive while Codex is still revealing the first tab.
  // Read the current surfaces after that operation, never from the previous render.
  return (chat: string) =>
    Effect.gen(function* () {
      if (current.get().chatId !== chat) return
      const strip = tabs.current.get()
      const active = strip.status === "ready" && strip.value.active === key
      const side = panels.opened.get().includes(key)
      if (side) yield* panels.close(id, inspectorId)
      if (active) yield* tabs.close(key)
      if (side || active) return
      const tab = yield* tabs.open(id, inspectorId, { fullView: false })
      if (tab._tag === "Supported" || current.get().chatId !== chat) return
      const fallback = yield* panels.open(id, inspectorId, "side")
      if (fallback._tag === "Unsupported")
        yield* notices.show({ tone: "warning", title: "Suivi indisponible dans cette fenêtre" })
    }).pipe(Semaphore.withPermit(mutex))
})

function HeaderButton({
  tabs,
  toggle,
}: {
  tabs: Navigation
  toggle: Effect.Success<typeof headerToggle>
}) {
  const { hub } = tabs
  const id = useActiveChat()
  const entry = useReadable(hub.boards).get(id ?? "")
  const tab = useTab(tabs.inspect)
  const side = usePanel(tabs.inspect)
  if (id === null) return null
  const expanded = tab.isActive || side.isOpen
  const onClick = () => {
    hub.launch(toggle(id))
  }
  return entry ? (
    <Summary key={id} board={entry.board} expanded={expanded} onOpen={onClick} />
  ) : (
    <TrackingButton key={id} expanded={expanded} onOpen={onClick} />
  )
}

const navigation = (hub: Hub, toggle: Effect.Success<typeof headerToggle>) => {
  const tabs: Navigation = {
    hub,
    agent: defineTab({
      id: agentTabId,
      title: "Agent",
      icon: "user",
      component: () => <AgentScreen {...tabs} />,
    }),
    inspect: defineTab({
      id: inspectorId,
      title: "Suivi",
      icon: "sidebar",
      component: () => <Screen tabs={tabs} mode="inspect" />,
    }),
    overview: defineTab({
      id: "tickets",
      title: "Tickets",
      icon: "board",
      component: () => <Screen tabs={tabs} mode="overview" />,
    }),
  }
  return {
    ...tabs,
    Root: () => <RootSummary hub={hub} open={useOpen(tabs)} />,
    Header: () => <HeaderButton tabs={tabs} toggle={toggle} />,
  }
}

export const plugin = definePlugin({
  id: "orchestrator",
  name: "Orchestrator",
  inject: [
    Slots,
    ChatNavigation,
    ConversationState,
    ContextMenu,
    Workspace,
    Sessions,
    SessionWorkflow,
    Storage,
    Trackers,
    Worktrees,
    Composer,
    Tabs,
    Panels,
    Notifications,
  ],
  config: Schema.Struct({}),
  setup: () =>
    Effect.gen(function* () {
      const hub = yield* createHub
      const { inspect, overview, agent, Header, Root } = navigation(hub, yield* headerToggle)
      yield* registerTab(inspect)
      yield* registerTab(overview)
      yield* registerTab(agent)
      yield* registerProject(hub)
      yield* mount(Anchors.Composer.Above, Root)
      yield* mount(Anchors.Window.TitleBar, Header)
      const start = yield* setupNewChat(hub, inspectorId)
      yield* mount(Anchors.NewChat.Setup, ({ cwd }) => <NewChatSwitch start={start} cwd={cwd} />)
      yield* mount(Anchors.Settings.Section, () => <Preferences hub={hub} />)
    }),
})
