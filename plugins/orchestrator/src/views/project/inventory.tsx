import { projectWorktrees, type ProjectCheckout } from "@chatgpt-mod/sdk"
import { Button, Dialog, IconButton, cssVar } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useEffect, useState, useRef } from "react"

import type { Hub } from "../../tracking/hub.ts"
import { between, heading, line, pane, secondary, stack } from "../presentation.tsx"
import { SavedInventory } from "./saved-inventory.tsx"
const labels = {
  active: "En activité",
  inspect: "À vérifier",
  ready: "Retirable",
  retained: "Conservée",
}
const reason = (item: ProjectCheckout) => {
  if (item.reason === "Dirty") return "Fichiers modifiés. Vérifiez la copie avant de continuer."
  if (item.state === "retained") return "Fin de mission à confirmer dans la session."
  if (item.state === "inspect") return "Propriété ou état à vérifier. Copie conservée."
  return item.state === "ready"
    ? "Restitution en attente. La branche sera conservée."
    : "Un agent utilise cette copie."
}

type InventoryProps = { hub: Hub; projectId: string; ids: string[]; refresh: unknown }
const useInventory = ({ hub, projectId, ids, refresh }: InventoryProps) => {
  const [rows, setRows] = useState<readonly ProjectCheckout[]>()
  const [selected, select] = useState<ProjectCheckout | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const key = JSON.stringify(ids)
  const generation = useRef(0)
  const load = (chosen?: ProjectCheckout) => {
    const token = ++generation.current
    setBusy(true)
    setError("")
    const inventory = projectWorktrees(projectId, ids)
    hub.launch(
      Effect.gen(function* () {
        if (chosen) yield* inventory.retry(chosen)
        const result = yield* inventory.list
        if (token === generation.current) setRows(result)
      }).pipe(
        Effect.catch(() =>
          Effect.sync(() => {
            setError("Vérification impossible. Actualisez les copies avant de réessayer.")
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (token !== generation.current) return
            setBusy(false)
            select(null)
          }),
        ),
      ),
    )
  }
  useEffect(() => {
    load()
  }, [key, projectId, refresh])
  return { rows, busy, select, selected, error, load }
}
type Actions = ReturnType<typeof useInventory>
const Copies = ({ rows, busy, select }: Actions) => (
  <>
    {" "}
    {rows?.map((item) => (
      <div
        key={item.lease.agentId}
        style={{
          ...stack,
          gap: 5,
          borderBottom: "1px solid " + cssVar("border"),
          paddingBottom: 12,
        }}
      >
        <div style={between}>
          <b>{item.lease.binding?.branch ?? "Copie de travail"}</b>
          <span>{labels[item.state]}</span>
        </div>
        <div style={{ ...secondary, overflowWrap: "anywhere", userSelect: "text" }}>
          {item.lease.binding?.cwd}
        </div>
        <div>{reason(item)}</div>
        {item.state === "ready" && (
          <Button
            disabled={busy}
            onClick={() => {
              select(item)
            }}
          >
            Examiner le retrait
          </Button>
        )}
      </div>
    ))}
  </>
)
const Remove = ({ selected, select, busy, load }: Actions) => (
  <Dialog
    open={selected !== null}
    title="Retirer cette copie ?"
    onOpenChange={() => {
      select(null)
    }}
    dismissible={!busy}
  >
    <p>{selected?.lease.binding?.cwd}</p>
    <p>Le dossier propre sera retiré. La branche et ses commits sont conservés.</p>
    <div style={line}>
      <Button
        disabled={busy}
        onClick={() => {
          select(null)
        }}
      >
        Annuler
      </Button>
      <Button
        color="danger"
        disabled={busy}
        onClick={() => {
          if (selected) load(selected)
        }}
      >
        Retirer la copie
      </Button>
    </div>
  </Dialog>
)

export const Inventory = (props: InventoryProps) => {
  const ops = useInventory(props)
  const { busy, load, error, rows } = ops
  return (
    <div style={{ ...stack, ...pane, padding: 22, height: "auto" }}>
      <div style={between}>
        <h2 style={heading}>Copies de travail</h2>
        <IconButton
          icon="refresh"
          label="Actualiser les copies"
          disabled={busy}
          onClick={() => {
            load()
          }}
        />
      </div>
      <div style={secondary}>
        Copies gérées des sessions connues du projet. Les branches restent intactes.
      </div>
      {error && <div role="alert">{error}</div>}
      {busy && <div role="status">Vérification…</div>}
      {rows?.length === 0 && !busy && <div>Aucune copie de travail à examiner.</div>}
      <Copies {...ops} />
      <Remove {...ops} />
      <SavedInventory hub={props.hub} ids={props.ids} />
    </div>
  )
}
