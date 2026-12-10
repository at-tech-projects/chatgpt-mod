import {
  Anchors,
  definePlugin,
  defineSetting,
  mount,
  Settings,
  Sidebar,
  type SidebarEntry,
  Slots,
  useSetting,
  useSidebarFilter,
} from "@chatgpt-mod/sdk"
import { SearchField } from "@chatgpt-mod/ui"
import { Schema } from "effect"
import { useMemo } from "react"

const Query = defineSetting("query", Schema.String, "")

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")

const label = (entry: SidebarEntry) =>
  entry.kind === "project" ? entry.project.name : entry.chat.title

const ProjectFilter = () => {
  const [query, setQuery] = useSetting(Query)
  const needle = normalize(query.trim())
  const filter = useMemo(
    () =>
      needle === "" ? null : (entry: SidebarEntry) => normalize(label(entry)).includes(needle),
    [needle],
  )
  useSidebarFilter(filter)
  return (
    <SearchField
      value={query}
      onChange={setQuery}
      placeholder="Filtrer projets et chats…  (Ctrl+Maj+F)"
      shortcut="mod+shift+f"
    />
  )
}

/** Search field above the projects that filters the sidebar; the query persists across restarts. */
export const plugin = definePlugin({
  id: "project-filter",
  name: "Project filter",
  inject: [Slots, Sidebar, Settings],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Sidebar.ProjectsHeader, ProjectFilter),
})
