import { useState } from "react"
import { createRoot } from "react-dom/client"

import { reviewed, reviewCount } from "../export/selection.ts"
import { Delivery } from "./delivery.tsx"
import { Header } from "./header.tsx"
import { load, useJournal, type Journal } from "./journal.ts"
import { Navigation } from "./navigation.tsx"
import { useSelection } from "./selection.ts"
import { Viewer } from "./viewer.tsx"

function App({ j }: { j: Journal }) {
  useJournal(j)
  const selection = useSelection(j)
  const { f, list, active } = selection
  const [exporting, show] = useState<ReturnType<typeof reviewed> | null>(null)

  return (
    <>
      <Header
        {...selection}
        visit={(s) => {
          selection.update({ ...f, theme: s.theme, isolated: s.isolated, status: "all", term: "" })
          selection.go(s)
        }}
        count={reviewCount(j, f.plugin)}
        open={() => {
          show(reviewed(j, f.plugin))
        }}
      />
      <Navigation {...selection} />
      {list.length > 0 ? (
        <Viewer key={active.id} {...selection} />
      ) : (
        <div className="empty">Aucune vue pour ce filtre.</div>
      )}
      {exporting && (
        <Delivery
          items={exporting}
          close={() => {
            show(null)
          }}
        />
      )}
    </>
  )
}

const root = document.querySelector("#root")
if (root)
  try {
    const data = await load()
    if (data) createRoot(root).render(<App j={data} />)
  } catch (error) {
    root.textContent = String(error)
  }
