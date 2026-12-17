import { Schema } from "effect"

import { RequestData, type Session } from "../core/contracts.ts"
import type { Shot } from "../model.ts"

export const post = (path: string, body: BodyInit, type = "application/json") =>
  fetch(path, {
    method: "POST",
    headers: { "X-Review": "1", "Content-Type": type },
    body,
    keepalive: typeof body === "string" && body.length < 16000,
  })

const activeKey = "atelier:session"
export const positionKey = (session: string) => "atelier:view:" + session
export const draftKey = (session: string) => "atelier:outbox:" + session
export const listKeys = () => Object.keys(localStorage).filter((key) => key.startsWith("atelier:"))
export const remember = (session: string) => {
  localStorage.setItem(activeKey, session)
}
export const switchSession = (id: string) => {
  remember(id)
  location.assign("/?session=" + encodeURIComponent(id))
}
export const selected = () =>
  new URLSearchParams(location.search).get("session") ?? localStorage.getItem(activeKey)
export const last = () =>
  location.hash.slice(1) ||
  (localStorage.getItem(positionKey(selected() ?? "")) ?? localStorage.getItem("atelier:last"))
export const recover = (session: Session, shots: Shot[]) => {
  const key = draftKey(session.id)
  const raw = localStorage.getItem(key)
  if (raw === null) return []
  const pending = Schema.decodeUnknownSync(Schema.Array(RequestData))(JSON.parse(raw))
  const known = new Set(shots.map((s) => s.id))
  return pending.filter(
    (r) => r.session === session.id && (r.action.kind !== "edit" || known.has(r.action.save.id)),
  )
}
