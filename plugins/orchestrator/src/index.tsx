import {
  Anchors,
  ChatNavigation,
  Composer,
  ConversationState,
  definePlugin,
  defineTab,
  mount,
  Notifications,
  Panels,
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
  useTabs,
  Workspace,
  Worktrees,
} from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"
import { useEffect, useState } from "react"

import { agentTabId } from "./agent/focus.ts"
import { AgentScreen } from "./agent/screen.tsx"
import { createHub, type Hub, inspectorId } from "./tracking/hub.ts"
import { Inspector, NewChatSwitch, Overview, Summary } from "./views/index.tsx"
import { Preferences } from "./views/settings/project-settings.tsx"
import { RootSummary } from "./views/tracking/root-summary.tsx"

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
  const show = async (full: boolean) => {
    const support = await open(full ? overview : inspect, { fullView: full })
    if (support._tag === "Supported") return
    const fallback = await (full ? list : side).open()
    if (fallback._tag === "Unsupported")
      notify({ tone: "warning", title: "Suivi indisponible dans cette fenêtre" })
  }
  return (full: boolean) => {
    void show(full)
  }
}

function Screen({ mode, tabs }: { mode: "inspect" | "overview"; tabs: Navigation }) {
  const { hub } = tabs
  const id = useActiveChat()
  const records = useReadable(hub.boards)
  const entry = id === null ? undefined : records.get(id)
  const [error, setError] = useState("")
  const open = useOpen(tabs)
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

function HeaderButton({ tabs }: { tabs: Navigation }) {
  const { hub } = tabs
  const id = useActiveChat()
  const entry = useReadable(hub.boards).get(id ?? "")
  const open = useOpen(tabs)
  if (id === null) return null
  if (entry)
    return (
      <Summary
        board={entry.board}
        onOpen={() => {
          open(false)
        }}
      />
    )
  return (
    <Button
      size="sm"
      variant="ghost"
      color="primary"
      onClick={() => {
        open(false)
      }}
    >
      Orchestrator
    </Button>
  )
}

const navigation = (hub: Hub) => {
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
      icon: "filter",
      component: () => <Screen tabs={tabs} mode="overview" />,
    }),
  }
  return {
    ...tabs,
    Root: () => <RootSummary hub={hub} open={useOpen(tabs)} />,
    Header: () => <HeaderButton tabs={tabs} />,
  }
}

export const plugin = definePlugin({
  id: "orchestrator",
  name: "Orchestrator",
  inject: [
    Slots,
    ChatNavigation,
    ConversationState,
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
      const { inspect, overview, agent, Header, Root } = navigation(hub)
      yield* registerTab(inspect)
      yield* registerTab(overview)
      yield* registerTab(agent)
      yield* mount(Anchors.Composer.Above, Root)
      yield* mount(Anchors.Window.TitleBar, Header)
      yield* mount(Anchors.NewChat.Setup, ({ cwd }) => (
        <NewChatSwitch hub={hub} inspector={inspectorId} cwd={cwd} />
      ))
      yield* mount(Anchors.Settings.Section, () => <Preferences hub={hub} />)
    }),
})
