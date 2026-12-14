import { useStorage } from "@chatgpt-mod/sdk"
import { cssVar } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useEffect, useMemo, useState } from "react"

import { countLabel, type PanelProps } from "../views/model.ts"
import { secondary, stack } from "../views/presentation.tsx"
import { Refinement } from "./dialog.tsx"
import { outcomes } from "./guidance.ts"
import { refinementStore, type RefinementState } from "./state.ts"
import { hasPlan, pendingProposal } from "./suggest.ts"

export { useReply } from "./reply.ts"

interface Props extends PanelProps {
  chatId: string
  /** The proposal kept from the last reply of the root. */
  reply: string
}

// Read again after each load of the board: a conversion changes the tickets and the sheet.
const useStoredSheet = ({ view }: PanelProps, chatId: string) => {
  const db = useStorage({ projectId: view.projectId, chatId })
  const store = useMemo(() => refinementStore(view.source), [view.source])
  const [stored, setStored] = useState<{ value: RefinementState | undefined }>()
  const { busy, tickets } = view
  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    Effect.runFork(
      db.read(store).pipe(
        Effect.match({
          onSuccess: ({ value }) => {
            setStored({ value: value ?? undefined })
          },
          onFailure: () => {
            setStored({ value: undefined })
          },
        }),
      ),
      { signal: controller.signal },
    )
    return () => {
      controller.abort()
    }
  }, [db, store, busy, tickets])
  return stored
}

/** The split proposed by the last reply, while no ticket came from it. */
const useProposedSplit = ({ board, view, chatId, reply }: Props) => {
  const stored = useStoredSheet({ board, view }, chatId)
  // Creating the tickets hides the proposal. Its open sheet must stay until the person closes it.
  const [held, hold] = useState<ReturnType<typeof pendingProposal>>(null)
  const plan =
    stored === undefined
      ? null
      : pendingProposal(
          reply,
          stored.value,
          view.tickets.map((ticket) => ticket.title),
        )
  return {
    plan: plan ?? held,
    onOpenChange: (open: boolean) => {
      hold(open ? plan : null)
    },
  }
}

const Offer = (props: Props) => {
  const { board, view, reply } = props
  const { plan, onOpenChange } = useProposedSplit(props)
  if (!plan) return null
  return (
    <section
      aria-label="Découpage proposé"
      style={{
        ...stack,
        gap: 6,
        padding: "8px 10px",
        marginBlock: 4,
        border: "1px solid " + cssVar("border"),
        borderRadius: cssVar("radius-lg"),
      }}
    >
      <strong>Découpage proposé · {countLabel(plan.rows.length, "ticket", "tickets")}</strong>
      <ol style={{ ...secondary, margin: 0, paddingInlineStart: 18 }}>
        {plan.rows.map((row) => (
          <li key={row.title}>{row.title}</li>
        ))}
      </ol>
      <span style={secondary}>
        Relisez les résultats et leurs prérequis. Rien n’est créé ni lancé avant votre accord.
      </span>
      <div>
        <Refinement
          board={board}
          view={view}
          proposal={reply}
          label="Examiner le découpage"
          onOpenChange={onOpenChange}
        />
      </div>
    </section>
  )
}

// The local sheet is read only when the reply holds a split and the board can create it.
const offered = ({ board, reply }: Pick<Props, "board" | "reply">) =>
  board.createRefinement !== undefined && hasPlan(reply)

/** Offer in Suivi: the person opens the proposed results directly, then creates them. */
export const ProposedSplit = (props: Props) => (offered(props) ? <Offer {...props} /> : null)

const Fallback = ({ board, view, seed }: PanelProps & { seed: string }) => (
  <Refinement
    board={board}
    view={view}
    seed={seed}
    origin={seed ? "Réponse de la racine" : "Saisie personnelle"}
    label={outcomes(seed).length > 1 ? "Découpage conseillé" : "Affiner un besoin"}
  />
)

const SplitButton = (props: Props) => {
  const { plan, onOpenChange } = useProposedSplit(props)
  const { board, view, reply } = props
  if (!plan) return <Fallback board={board} view={view} seed={reply} />
  return (
    <Refinement
      board={board}
      view={view}
      proposal={reply}
      label="Examiner le découpage"
      onOpenChange={onOpenChange}
    />
  )
}

/** In the steering bar, a proposed split also opens on its results. */
export const RefineFromReply = ({ board, view, seed }: PanelProps & { seed: string }) => {
  const chatId = view.protectedSession?.chatId
  if (chatId === undefined || !offered({ board, reply: seed }))
    return <Fallback board={board} view={view} seed={seed} />
  return <SplitButton board={board} view={view} chatId={chatId} reply={seed} />
}
