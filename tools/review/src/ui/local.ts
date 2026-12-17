import { Schema } from "effect"

import { RequestData, type Session } from "../core/contracts.ts"

export const post = (path: string, body: BodyInit, type = "application/json") =>
  fetch(path, {
    method: "POST",
    headers: { "X-Review": "1", "Content-Type": type },
    body,
    keepalive: typeof body === "string" && body.length < 16000,
  })

const activeKey = "atelier:session"
export const positionKey = (session: string) => "atelier:view:" + session
const draftKey = (session: string) => "atelier:outbox:" + session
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
// Keep ownership for the document lifetime, including when a duplicated tab
// inherits sessionStorage. Closing or reloading releases the browser lock.
function claim(key: string) {
  const result = Promise.withResolvers<boolean>()
  void navigator.locks
    .request(key, { ifAvailable: true }, (lock) => {
      result.resolve(lock !== null)
      if (lock) return new Promise<void>(() => {})
      return null
    })
    .catch(result.reject)
  return result.promise
}

const draftKeys = (prefix: string) =>
  listKeys().filter((k) => k === prefix || k.startsWith(prefix + ":"))

export function forget(session: string) {
  const prefix = draftKey(session)
  for (const key of draftKeys(prefix)) localStorage.removeItem(key)
  sessionStorage.removeItem(prefix)
  localStorage.removeItem(positionKey(session))
}

export const recover = async (session: Session) => {
  const prefix = draftKey(session.id)
  const previous = sessionStorage.getItem(prefix)
  const keys = draftKeys(prefix)
  if (previous !== null && keys.includes(previous)) keys.unshift(previous)
  for (const key of new Set([...keys, prefix + ":" + crypto.randomUUID()])) {
    // Only claim one queue. Other live tabs retain their own drafts.
    // oxlint-disable-next-line no-await-in-loop
    if (!(await claim(key))) continue
    sessionStorage.setItem(prefix, key)
    const raw = localStorage.getItem(key)
    const queue =
      raw === null ? [] : [...Schema.decodeUnknownSync(Schema.Array(RequestData))(JSON.parse(raw))]
    if (queue.some((r) => r.session !== session.id)) throw new Error("Brouillon d’une autre revue.")
    return { key, queue }
  }
  throw new Error("Brouillon indisponible.")
}
