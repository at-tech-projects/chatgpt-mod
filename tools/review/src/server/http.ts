import { Schema } from "effect"

import { Manage, RequestData } from "../core/contracts.ts"
import { validName } from "../core/session.ts"
import type { Shot } from "../model.ts"
import { filesApi } from "./files.ts"
import type { storage } from "./storage.ts"

type Store = ReturnType<typeof storage>
const decode = Schema.decodeUnknownSync(RequestData)
const missing = () => new Response(null, { status: 404 })
const denied = () => new Response(null, { status: 403 })
const json = (value: unknown) => Response.json(value, { headers: { "Cache-Control": "no-store" } })

export const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Atelier · Revue graphique</title><link rel="stylesheet" href="/app.css"></head><body style="margin:0"><div id="root"></div><link rel="icon" href="data:,"><script type="module" src="/app.js"></script></body></html>`

const getData = (url: URL, store: Store, shots: Shot[]) => {
  if (url.pathname.startsWith("/image/")) return getImage(url, store)
  const scopes = new Set(shots.map((shot) => shot.plugin))
  const scope = url.searchParams.get("plugin")
  const session = url.searchParams.get("session")
  const history = url.pathname.startsWith("/history/")
  if (history && session !== null) return getHistory(url, store, session, scopes)
  const list = store.list().filter((s) => scopes.has(s.scope))
  const selected =
    session === null
      ? list.find((s) => !s.archived && (scope === null || s.scope === scope))
      : list.find((s) => s.id === session)
  if (!selected) return missing()
  if (history) return getHistory(url, store, selected.id, scopes)
  if (url.pathname === "/data" || url.pathname === "/feedback") {
    const state = store.read(selected.id)
    if (!state) return missing()
    if (url.pathname === "/data")
      return json({ shots, entries: state.entries, state, sessions: list })

    const data = {
      ...state,
      shots: shots.filter((s) => s.plugin === scope && s.plugin === state.session.scope),
    }
    return json(
      data.shots.flatMap((shot) => {
        const entry = data.entries[shot.id]
        if (
          !entry ||
          entry.review.excluded === true ||
          entry.hash !== shot.hash ||
          (entry.review.decision === "pending" && entry.review.notes.length === 0)
        )
          return []
        return [
          {
            session: state.session,
            shot,
            review: entry.review,
            image: url.origin + "/image/" + shot.hash,
          },
        ]
      }),
    )
  }
  return missing()
}
const getHistory = (url: URL, store: Store, id: string, scopes: Set<string>) => {
  const scope = store.scope(id)
  if (scope === undefined || !scopes.has(scope)) return missing()
  return json(store.history(id, url.pathname.slice(9)))
}
const getImage = (url: URL, store: Store) => {
  if (url.pathname.startsWith("/image/")) {
    const png = store.image(url.pathname.slice(7))
    return png
      ? new Response(new Uint8Array(png), {
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "private, max-age=31536000, immutable",
          },
        })
      : missing()
  }
  return missing()
}

export const api = (store: Store, shots: Shot[], output: string, origin: string) => {
  const files = filesApi(store, shots, output)
  const mutate = mutations(store, shots)
  return async (request: Request) => {
    const url = new URL(request.url)
    if (request.headers.get("host") !== new URL(origin).host) return denied()
    if (request.method === "GET" && ["/usage", "/backup"].includes(url.pathname))
      return files(request)

    if (request.method === "GET") return getData(url, store, shots)
    if (
      request.method !== "POST" ||
      request.headers.get("origin") !== origin ||
      request.headers.get("x-review") !== "1"
    )
      return denied()
    if (url.pathname === "/export") {
      if (request.headers.get("content-type") !== "application/zip") return denied()
      const path = output + "/exports/revue-" + crypto.randomUUID() + ".zip"
      await Bun.write(path, await request.arrayBuffer())
      return json({ path })
    }
    if (url.pathname === "/clean") return files(request)
    return mutate(request, url)
  }
}
const manageSession = async (
  store: Store,
  request: Request,
  availableScope: (id: string) => string | undefined,
) => {
  const command = await request
    .json()
    .then((data) => Schema.decodeUnknownSync(Manage)(data))
    .catch(() => null)
  if (!command || !validName(command)) return new Response(null, { status: 400 })
  if (availableScope(command.session) === undefined) return missing()
  const result = store.manage(command)
  return result ? json(result) : new Response(null, { status: 409 })
}

const mutations = (store: Store, shots: Shot[]) => {
  const scopes = new Set(shots.map((shot) => shot.plugin))
  const availableScope = (id: string) => {
    const scope = store.scope(id)
    return scope !== undefined && scopes.has(scope) ? scope : undefined
  }
  const known = new Map(shots.map((s) => [s.id, s]))
  return async (request: Request, url: URL) => {
    if (url.pathname === "/sessions") return manageSession(store, request, availableScope)
    if (url.pathname !== "/save") return missing()
    const input = await request
      .json()
      .then((data) => decode(data))
      .catch(() => null)
    if (!input) return new Response(null, { status: 400 })
    const scope = availableScope(input.session)
    if (scope === undefined) return missing()
    const record = store.act(input, () => {
      if (input.action.kind !== "edit") return true
      const { save } = input.action
      const shot = known.get(save.id)
      return shot !== undefined && shot.hash === save.hash && shot.plugin === scope
    })
    if (record === undefined) return new Response(null, { status: 400 })
    return record ? json(record) : new Response(null, { status: 409 })
  }
}
