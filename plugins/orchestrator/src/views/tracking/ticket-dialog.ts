import type { TrackerTicket } from "@chatgpt-mod/sdk"
import { Equal } from "effect"
import { useState, useRef, useEffect } from "react"

import { meta } from "../../project/catalog.ts"
import { type PanelProps, sourceKey } from "../model.ts"
export const useTicketDialog = <T>({ board, view }: PanelProps) => {
  const [dialog, setDialog] = useState<{ owner: typeof board; target: string; value: T }>()
  const target = JSON.stringify([view.projectId, sourceKey(view)])
  const changed = dialog !== undefined && (dialog.owner !== board || dialog.target !== target)
  useEffect(() => {
    if (changed) setDialog(undefined)
  }, [changed])
  const open = (value: T) => {
    if (board.view.get() === view) setDialog({ owner: board, target, value })
  }
  const close = () => {
    setDialog(undefined)
  }
  return [changed ? undefined : dialog?.value, open, close] as const
}
export const useLinkVersion = ({ initial, view }: PanelProps & { initial?: TrackerTicket }) => {
  const previous = useRef(
    initial && view.library ? meta(view.library.book, initial.id)?.links : undefined,
  )
  const current = initial && view.library ? meta(view.library.book, initial.id)?.links : undefined
  return !Equal.equals(previous.current, current)
}
