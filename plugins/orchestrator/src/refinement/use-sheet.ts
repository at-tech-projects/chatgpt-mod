import { useStorage, type StorageError, type TrackerTicket } from "@chatgpt-mod/sdk"
import { Effect } from "effect"
import { useEffect, useMemo, useRef, useState } from "react"

import type { PanelProps } from "../views/model.ts"
import { proposal } from "./guidance.ts"
import { initialState, refinementStore, type RefinementState } from "./state.ts"
import { fromProposal } from "./suggest.ts"

const explain = (error: StorageError) =>
  error.code === "Conflict"
    ? "Fiche modifiée ailleurs. Copiez vos changements et rouvrez la fiche."
    : "Fiche indisponible. Vérifiez le stockage local et son quota."

type Document = { value: RefinementState; revision: number }

const useMounted = () => {
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}
type Review = { revision: number; ticket: TrackerTicket | undefined; text: string }

interface Opening {
  seed: string
  origin: string | undefined
  ticket: TrackerTicket | undefined
  /** A reply proposing a split. The sheet opens on its results. */
  proposal: string | undefined
}

/** The sheet shown while the stored one loads. */
export const openingSheet = ({ seed, origin, ticket, proposal: reply }: Opening) =>
  reply === undefined
    ? initialState(
        seed,
        origin ?? (ticket ? "Ticket · " + ticket.title : "Saisie personnelle"),
        ticket,
      )
    : fromProposal(reply)

/** Builds the opened sheet from the stored one, for example from a split proposed in the chat. */
type Prepare = (stored: RefinementState | undefined) => RefinementState
const usePrepare = (reply: string | undefined): Prepare | undefined =>
  useMemo(
    () => (reply === undefined ? undefined : (stored) => fromProposal(reply, stored)),
    [reply],
  )

const useDocument = (
  { view }: PanelProps,
  chatId: string,
  initial: RefinementState,
  prepare?: Prepare,
) => {
  const db = useStorage({ projectId: view.projectId, chatId })
  const store = useMemo(() => refinementStore(view.source), [view.source])
  const [sheet, setSheet] = useState<Document>()
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const [batch, setBatch] = useState(false)
  const mounted = useMounted()
  useEffect(() => {
    if (sheet && (!batch || view.busy)) return
    const controller = new AbortController()
    Effect.runFork(
      db.read(store).pipe(
        Effect.match({
          onSuccess: ({ value, revision }) => {
            const stored = value ?? undefined
            const opened = prepare ? prepare(stored) : (stored ?? initial)
            setSheet({ value: opened, revision })
            setStatus(stored !== undefined && opened === stored ? "Fiche enregistrée" : "")
            setBatch(false)
          },
          onFailure: (e) => {
            setError(explain(e))
            setBatch(false)
          },
        }),
      ),
      { signal: controller.signal },
    )
    return () => {
      controller.abort()
    }
  }, [batch, db, store, initial, prepare, view.busy, sheet])
  return {
    sheet,
    status,
    error,
    batch,
    setBatch,
    setSheet,
    setStatus,
    storage: { db, store, setError, mounted },
  }
}

export const useSheet = (
  props: PanelProps,
  chatId: string,
  initial: RefinementState,
  reply?: string,
) => {
  const { board, view } = props
  const { sheet, status, error, batch, setBatch, setSheet, setStatus, storage } = useDocument(
    props,
    chatId,
    initial,
    usePrepare(reply),
  )
  const { db, store, setError, mounted } = storage
  const [edit, show] = useState<Review>()
  const [writing, setWriting] = useState(false)
  const busy = view.busy || writing || batch
  const write = (value: RefinementState | null, done?: (revision: number) => void) => {
    if (!sheet || busy || board.view.get() !== view) return
    setWriting(true)
    setError("")
    Effect.runFork(
      db.compareAndSet(store, sheet.revision, value).pipe(
        Effect.match({
          onFailure: (e) => {
            setWriting(false)
            setError(explain(e))
          },
          onSuccess: (revision) => {
            setWriting(false)
            if (value) setSheet({ value, revision })
            setStatus("Fiche enregistrée")
            if (mounted.current && board.view.get() === view) done?.(revision)
          },
        }),
      ),
    )
  }
  const review = (ticket?: TrackerTicket) => {
    if (sheet)
      write(sheet.value, (revision) => {
        show({ ticket, revision, text: proposal(sheet.value) })
      })
  }
  return { sheet, busy, status, error, write, setSheet, setStatus, setBatch, edit, review }
}

type Sheet = ReturnType<typeof useSheet>
export interface Fields extends PanelProps {
  state: RefinementState
  change: (next: RefinementState) => void
  save: Sheet["write"]
  busy: boolean
}
