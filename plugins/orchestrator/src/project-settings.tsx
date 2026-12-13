import { useProjects, useReadable } from "@chatgpt-mod/sdk"
import { Select } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useState, useEffect } from "react"

import type { Board } from "./board.ts"
import type { Hub } from "./hub.ts"
import { TrackerSettings } from "./views/index.tsx"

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
    return <p>Ouvrez le suivi dans une conversation du projet pour le configurer.</p>
  const name = options.get(id) ?? id
  return (
    <section style={{ maxWidth: 760 }}>
      <div
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
      >
        Projet
        <Select
          label="Projet"
          value={id}
          onChange={setPicked}
          options={[...options].map(([value, label]) => ({ value, label }))}
        />
      </div>
      <ProjectSettings key={id} id={id} name={name} hub={hub} />
    </section>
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
  return board ? <TrackerSettings board={board} /> : <p role="status">Chargement du projet…</p>
}
