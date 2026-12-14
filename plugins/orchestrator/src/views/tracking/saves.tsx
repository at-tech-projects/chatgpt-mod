import type { SavedChangesView } from "@chatgpt-mod/sdk"
import { Button, cssVar, Dialog } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useEffect, useState } from "react"

import type { Board, SaveRow, TicketProgress } from "../../tracking/board.ts"
import { ErrorMessage, line, secondary, stack } from "../presentation.tsx"

const short = (revision: string) => revision.slice(0, 7)
const files = (count: number) => String(count) + (count > 1 ? " fichiers" : " fichier")
const listing = ({ paths, total }: Pick<SaveRow, "paths" | "total">) =>
  paths.join(", ") + (total > paths.length ? " et " + String(total - paths.length) + " autres" : "")

const restoredText = (save: SaveRow) =>
  [
    "Reprise de la tentative " +
      String(save.attempt) +
      " par la tentative " +
      String(save.next ?? save.attempt + 1),
    files(save.restored?.total ?? save.total),
    save.restored?.merged === true ? "combinée avec la branche" : "",
    save.restored && save.restored.skippedTotal > 0
      ? files(save.restored.skippedTotal) + " écartés, restés dans " + short(save.revision)
      : "",
    save.removed ? files(save.removed.length) + " repris puis supprimés" : "",
  ]
    .filter(Boolean)
    .join(" · ")

/** One sentence per save, as the person reads it on the card. */
export const describeSave = (save: SaveRow) => {
  const kept = " · conservés dans " + short(save.revision)
  switch (save.state) {
    case "pending":
      return (
        "La tentative " +
        String(save.attempt) +
        " a laissé " +
        files(save.total) +
        " sans commit" +
        kept
      )
    case "restored":
      return restoredText(save)
    case "discarded":
      return "Modifications de la tentative " + String(save.attempt) + " écartées" + kept
    case "agent":
      return "Modifications de la tentative " + String(save.attempt) + " confiées à l’agent" + kept
    case "leftover":
      return (
        files(save.total) +
        " hors du commit de la tentative " +
        String(save.attempt) +
        " mis de côté" +
        kept
      )
    case "dropped":
      return "Sauvegarde " + short(save.revision) + " supprimée"
  }
}

const applies = {
  direct: "S’applique telle quelle",
  merge: "Sera combinée avec la branche",
  conflict: "En conflit avec la branche",
  contained: "Déjà dans la branche",
} as const

const counts = (file: SavedChangesView["files"][number]) =>
  file.binary ? "binaire" : "+" + String(file.added ?? 0) + " −" + String(file.removed ?? 0)

/** Read-only diff of a save, loaded when shown. */
export const useSavedView = (board: Board, ticketId: string, revision: string | undefined) => {
  const [view, setView] = useState<SavedChangesView>()
  const [error, setError] = useState("")
  useEffect(() => {
    setView(undefined)
    setError("")
    if (revision === undefined) return
    if (!board.inspectSaved) {
      setError("Consultation indisponible dans cette vue.")
      return
    }
    const controller = new AbortController()
    Effect.runFork(
      board
        .inspectSaved(ticketId, revision)
        .pipe(Effect.match({ onSuccess: setView, onFailure: setError })),
      { signal: controller.signal },
    )
    return () => {
      controller.abort()
    }
  }, [board, ticketId, revision])
  return { view, error }
}

export const SavedDiff = ({ view, error }: ReturnType<typeof useSavedView>) => {
  if (error) return <ErrorMessage error={error} />
  if (!view) return <span role="status">Lecture de la sauvegarde…</span>
  return (
    <div style={{ ...stack, gap: 8 }}>
      <span role="status">{applies[view.applies]}</span>
      <ul aria-label="Fichiers conservés" style={{ margin: 0, paddingInlineStart: 18 }}>
        {view.files.map((file) => (
          <li key={file.path}>
            {file.path} · {counts(file)}
            {file.restorable ? "" : " · jamais repris"}
          </li>
        ))}
      </ul>
      {view.total > view.files.length && (
        <span style={secondary}>
          {String(view.total - view.files.length)} autres fichiers non listés.
        </span>
      )}
      <pre
        aria-label="Modifications"
        style={{
          margin: 0,
          maxHeight: 320,
          overflow: "auto",
          fontFamily: cssVar("font-mono"),
          fontSize: cssVar("text-xs"),
          whiteSpace: "pre",
        }}
      >
        {view.patch === "" ? "Aucun texte à afficher." : view.patch}
      </pre>
      {view.truncated && <span style={secondary}>Diff tronqué à 256 Kio.</span>}
    </div>
  )
}

const SaveItem = ({
  save,
  show,
}: {
  readonly save: SaveRow
  readonly show: (revision: string) => void
}) => (
  <li style={{ ...stack, gap: 4 }}>
    <span>{describeSave(save)}</span>
    {save.state === "pending" && <span style={secondary}>{listing(save)}</span>}
    {save.state !== "dropped" && (
      <div style={line}>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            show(save.revision)
          }}
        >
          Voir les modifications
        </Button>
      </div>
    )}
  </li>
)

/** Saves and moved files of a ticket, with a read-only view of each save. */
export const SavesPanel = ({
  board,
  ticketId,
  progress,
}: {
  readonly board: Board
  readonly ticketId: string
  readonly progress: TicketProgress
}) => {
  const [shown, show] = useState<string | null>(null)
  const diff = useSavedView(board, ticketId, shown ?? undefined)
  const saves = progress.saves ?? []
  const parked = progress.parked ?? []
  if (saves.length === 0 && parked.length === 0) return null
  return (
    <section aria-label="Modifications conservées" style={{ ...stack, gap: 6 }}>
      <ul role="list" style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 6 }}>
        {saves.map((save) => (
          <SaveItem key={save.revision} save={save} show={show} />
        ))}
        {parked.map((item) => (
          <li key={item.path}>
            {"Fichiers ignorés de la tentative " +
              String(item.attempt) +
              " déplacés dans " +
              item.path +
              " · " +
              listing({ paths: item.entries, total: item.total })}
          </li>
        ))}
      </ul>
      <Dialog
        title="Modifications conservées"
        description={shown === null ? undefined : "Sauvegarde " + short(shown)}
        open={shown !== null}
        onOpenChange={() => {
          show(null)
        }}
      >
        <SavedDiff {...diff} />
      </Dialog>
    </section>
  )
}
