import {
  defineSetting,
  definePlugin,
  defineTab,
  Panels,
  registerTab,
  Settings,
  Tabs,
  useTabs,
  useTabState,
} from "@chatgpt-mod/sdk"
import { Button, TextArea } from "@chatgpt-mod/ui"
import { Schema } from "effect"

/** The tabs of the chat on screen, the app's own included, with actions on them. */
const OpenTabs = () => {
  const { tabs, active, activate, close } = useTabs()
  return (
    <ul aria-label="Onglets du chat" style={{ margin: 0, paddingInlineStart: 16 }}>
      {tabs.map((tab) => (
        <li key={tab.id}>
          {tab.id === active ? <strong>{tab.title}</strong> : tab.title}{" "}
          <Button variant="ghost" size="sm" onClick={() => void activate(tab.id)}>
            Afficher
          </Button>
          {tab.closable ? (
            <Button variant="ghost" size="sm" onClick={() => void close(tab.id)}>
              Fermer
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/** Tabs: a notes tab whose text survives restarts, opened from the app's main navigation. */
const Notes = () => {
  const [text, setText] = useTabState(NotesTab)
  return (
    <div style={{ display: "grid", gap: 16, padding: 16 }}>
      <TextArea label="Notes" value={text} onChange={setText} rows={8} />
      <OpenTabs />
    </div>
  )
}

const NotesTab = defineTab({
  id: "notes",
  title: "Notes",
  icon: "pencil",
  component: Notes,
  state: defineSetting("notes", Schema.String, ""),
  navigation: { label: "Notes" },
})

export const plugin = definePlugin({
  id: "example-tab",
  name: "Example: tab",
  inject: [Panels, Tabs, Settings],
  config: Schema.Struct({}),
  setup: () => registerTab(NotesTab),
})
