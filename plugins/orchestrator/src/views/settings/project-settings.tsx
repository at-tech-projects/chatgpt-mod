import { useProjects, useReadable } from "@chatgpt-mod/sdk"
import { cssVar, Select, SettingsRow } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useState, useEffect } from "react"

import type { Board } from "../../tracking/board.ts"
import type { Hub } from "../../tracking/hub.ts"
import { TrackerSettings } from "./tracker.tsx"

const note = { margin: 0, color: cssVar("text-secondary"), fontSize: cssVar("text-sm") }

/** Orchestrator's page in Mods: the project first, then that project's settings. */
export const Preferences = ({ hub }: { hub: Hub }) => {
  const projects = useProjects()
  const boards = useReadable(hub.boards)
  const [picked, setPicked] = useState("")
  const options = new Map<string, string>()
  if (projects.status === "ready")
    for (const item of projects.value) options.set(item.id, item.name)
  for (const entry of boards.values()) options.set(entry.location.projectId, entry.location.name)
  const id = options.has(picked) ? picked : options.keys().next().value
  if (id === undefined)
    return (
      <p style={note}>
        Aucun projet à configurer. Ouvrez Orchestrator dans une conversation d’un projet.
      </p>
    )
  const name = options.get(id) ?? id
  return (
    <div style={{ display: "grid", gap: 32 }}>
      {/* Alone in its block: the scope of the page, without the separator of a list row. */}
      <div>
        <SettingsRow
          label="Projet"
          description="Les réglages ci-dessous ne concernent que ce projet."
          control={
            <Select
              label="Projet"
              value={id}
              onChange={setPicked}
              options={[...options].map(([value, label]) => ({ value, label }))}
            />
          }
        />
      </div>
      <ProjectSettings key={id} id={id} name={name} hub={hub} />
    </div>
  )
}

const ProjectSettings = ({ id, name, hub }: { id: string; name: string; hub: Hub }) => {
  const [board, setBoard] = useState<Board>()
  useEffect(() => {
    let current = true
    hub.launch(
      hub.settings(id, name).pipe(
        Effect.flatMap((value) =>
          Effect.sync(() => {
            if (current) setBoard(value)
          }),
        ),
      ),
    )
    return () => {
      current = false
    }
  }, [id, hub, name])
  return board ? (
    <TrackerSettings board={board} />
  ) : (
    <p role="status" style={note}>
      Chargement du projet…
    </p>
  )
}
