import { readdir } from "node:fs/promises"
import { join } from "node:path"

import type { TrackerRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { publishStorageFile, readStorageFile } from "./storage-files.ts"
import { corrupt, unavailable } from "./tracker-files.ts"
import { decodeRow, page, pageSize, plan, type Row, ticket } from "./tracker-local.ts"

const format = ({ id, title, state, revision, initial, body }: Row) =>
  [
    "---",
    "id: " + id,
    "state: " + state,
    "revision: " + revision,
    "initial: " + initial,
    "---",
    "",
    "# " + title,
    "",
    body,
  ].join("\n")

const document =
  /^---\r?\nid: ([a-f0-9]+)\r?\nstate: (open|closed)\r?\nrevision: ([a-f0-9]+)\r?\ninitial: ([a-f0-9]+)\r?\n---\r?\n\r?\n# ([^\r\n]+)\r?\n\r?\n(.*)$/su

const parse = (text: string, id: string) =>
  Effect.gen(function* () {
    const match = document.exec(text)
    if (match?.[1] !== id) return yield* Effect.fail(corrupt())
    const [, , state, revision, initial, title, body] = match
    return yield* decodeRow({ id, title, state, revision, initial, body }).pipe(
      Effect.mapError(corrupt),
    )
  })

const list = (folder: string, cursor: string) =>
  Effect.gen(function* () {
    const names = yield* Effect.tryPromise({ try: () => readdir(folder), catch: unavailable })
    const ids = names
      .filter((name) => /^[a-f0-9]{32}\.md$/u.test(name))
      .map((name) => name.slice(0, -3))
      .filter((id) => id > cursor)
      .toSorted()
    const rows = yield* Effect.forEach(ids.slice(0, pageSize), (id) =>
      Effect.gen(function* () {
        const text = yield* readStorageFile(join(folder, id + ".md"))
        if (text === undefined) return yield* Effect.fail(unavailable())
        return yield* parse(text, id)
      }),
    )
    return page(rows, ids.length > pageSize)
  })

export const markdown = (folder: string, request: TrackerRequest, key: string) =>
  Effect.gen(function* () {
    if (request._tag === "List") return yield* list(folder, key)
    const file = join(folder, key + ".md")
    const text = yield* readStorageFile(file)
    const current = text === undefined ? undefined : yield* parse(text, key)
    const { row, write } = yield* plan(request, key, current)
    if (write) yield* publishStorageFile(file, new TextEncoder().encode(format(row)))
    return { _tag: "Saved", ticket: ticket(row) } as const
  })
