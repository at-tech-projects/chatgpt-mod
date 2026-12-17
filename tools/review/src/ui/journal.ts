import { Schema } from "effect"
import { useSyncExternalStore } from "react"

import { Session, State, type Action, type RequestData } from "../core/contracts.ts"
import { content } from "../core/timeline.ts"
import { current, PageData, type Shot, type Review } from "../model.ts"
import { post, recover, remember, selected } from "./local.ts"

const Data = Schema.Struct({ ...PageData.fields, state: State, sessions: Schema.Array(Session) })
const send = async (req: RequestData) => {
  const res = await post("/save", JSON.stringify(req))
  if (!res.ok)
    throw new Error(res.status === 409 ? "Conflit entre fenêtres." : "Sauvegarde impossible.")
  return Schema.decodeUnknownSync(State)(await res.json())
}

const preview = (base: State, pending: RequestData[], error = "") => {
  const entries = { ...base.entries }
  for (const req of pending) {
    if (req.action.kind !== "edit") continue
    const s = req.action.save
    entries[s.id] = {
      ...s,
      review: content(s.review) ? s.review : { decision: "pending", notes: [] },
      time: new Date().toISOString(),
    }
  }
  const locked = base.session.archived || pending.some((r) => r.action.kind !== "edit")
  return { ...base, entries, error, pending: pending.length, locked }
}

function writer(queue: RequestData[], emit: (error?: string, state?: State) => void) {
  let busy = false
  return async () => {
    if (busy) return
    busy = true
    try {
      while (queue.length > 0) {
        const req = queue[0]
        if (!req) break
        // One request at a time: the next revision depends on this response.
        // oxlint-disable-next-line no-await-in-loop
        const result = await send(req)
        queue.shift()
        emit("", result)
      }
    } catch (e) {
      emit(String(e))
    } finally {
      busy = false
    }
  }
}

const journal = async ({ state: initial, sessions, shots: catalog }: typeof Data.Type) => {
  const scope = initial.session.scope
  const shots = catalog.filter((s) => s.plugin === scope)
  const { key, queue } = await recover(initial.session)
  let base = initial
  let view = preview(base, queue)
  const listeners = new Set<() => void>()
  const emit = (error = "", state?: State) => {
    if (state) base = state
    view = preview(base, queue, storeQueue(key, queue, error))
    for (const listener of listeners) listener()
  }
  const flush = writer(queue, emit)
  const act = (action: Action) => {
    if (view.locked) return
    const previous = queue.at(-1)
    queue.push({
      session: base.session.id,
      token: crypto.randomUUID(),
      revision: previous ? previous.revision + 1 : base.session.revision,
      action,
    })
    emit()
    void flush()
  }
  void flush()
  return {
    shots,
    sessions,
    scope,
    act,
    update: (s: Shot, review: Review, mode?: "restore") => {
      const save = { id: s.id, hash: s.hash, revision: view.entries[s.id]?.revision ?? 0, review }
      act({ kind: "edit", save: mode === "restore" ? { ...save, restore: true } : save })
    },
    draft: () => JSON.stringify(queue, null, 2),
    retry: () => {
      void flush()
    },
    discard: () => {
      localStorage.removeItem(key)
      location.reload()
    },
    read: (s: Shot) => current(view.entries[s.id], s),
    snapshot: () => view,
    subscribe: subscribe(listeners),
  }
}
export type Journal = Awaited<ReturnType<typeof journal>>
export const useJournal = (j: Journal) => useSyncExternalStore(j.subscribe, j.snapshot)

export const load = async () => {
  const id = selected()
  const query = new URLSearchParams(location.search)
  if (id !== null) query.set("session", id)
  let response = await fetch("/data?" + query.toString())
  if (response.status === 404) response = await fetch("/data")
  const data = Schema.decodeUnknownSync(Data)(await response.json())
  const requested =
    data.shots.find((s) => s.id === location.hash.slice(1))?.plugin ?? query.get("plugin")
  if (requested !== null && data.state.session.scope !== requested) {
    const match = data.sessions.find((s) => s.scope === requested && !s.archived)
    if (match) {
      const target = new URLSearchParams({ session: match.id })
      if (query.get("mode") === "solo") target.set("mode", "solo")
      location.replace("/?" + target.toString() + location.hash)
      return
    }
  }
  remember(data.state.session.id)
  data.shots.sort((a, b) => a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title))
  return journal(data)
}

function storeQueue(key: string, queue: RequestData[], error: string) {
  try {
    if (queue.length > 0) localStorage.setItem(key, JSON.stringify(queue))
    else localStorage.removeItem(key)
    return error
  } catch {
    return "Stockage du navigateur indisponible."
  }
}

const subscribe = (listeners: Set<() => void>) => (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
