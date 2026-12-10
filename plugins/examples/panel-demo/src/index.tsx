import {
  Anchors,
  definePanel,
  definePlugin,
  mount,
  Panels,
  registerPanel,
  Slots,
  useProjects,
  usePanel,
  Workspace,
} from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"

/** Panels: a project list shown in a side panel or in its own window. */
const ProjectList = () => {
  const projects = useProjects()
  if (projects.status !== "ready") return <p style={{ padding: 16 }}>{projects.status}</p>
  return (
    <ul style={{ padding: 16, margin: 0 }}>
      {projects.value.map((project) => (
        <li key={project.id}>{project.name}</li>
      ))}
    </ul>
  )
}

const ProjectsPanel = definePanel({
  id: "projects",
  title: "Projets",
  component: ProjectList,
  width: 480,
  height: 640,
})

const Open = () => {
  const panel = usePanel(ProjectsPanel)
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => void (panel.isOpen ? panel.close() : panel.open("side"))}
      >
        Projets
      </Button>
      <Button
        variant="ghost"
        size="sm"
        title="Ouvrir dans une fenêtre"
        onClick={() => void panel.open("window")}
      >
        ⧉
      </Button>
    </>
  )
}

export const plugin = definePlugin({
  id: "example-panel",
  name: "Example: panel",
  inject: [Slots, Panels, Workspace],
  config: Schema.Struct({}),
  setup: () => Effect.all([registerPanel(ProjectsPanel), mount(Anchors.Window.TitleBar, Open)]),
})
