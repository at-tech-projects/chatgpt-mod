import type { ServerRequest } from "../../profiles.ts"

/**
 * Codex 26.1201 handles app-server requests to the client (approvals) in its main process and
 * pushes each chat's state to the page over the RPC port: a call whose first argument holds
 * requests: [{ method, id, params }] (verified live on 2026-12-11). Arrays may be escaped the
 * Cap'n Web way ([[...]]).
 */
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const unescape = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    const inner: unknown = value[0]
    return value.length === 1 && Array.isArray(inner) ? inner.map(unescape) : value.map(unescape)
  }
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, unescape(entry)]))
  }
  return value
}

const isRequest = (value: unknown): value is ServerRequest =>
  isRecord(value) &&
  typeof value["method"] === "string" &&
  (typeof value["id"] === "string" || typeof value["id"] === "number") &&
  isRecord(value["params"])

export const serverRequests26_1201 = (
  args: ReadonlyArray<unknown>,
): ReadonlyArray<ServerRequest> => {
  const state = args[0]
  if (!isRecord(state)) return []
  const requests = unescape(state["requests"])
  return Array.isArray(requests) ? requests.filter(isRequest) : []
}
