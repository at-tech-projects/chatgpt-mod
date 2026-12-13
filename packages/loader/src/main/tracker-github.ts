import { open, unlink } from "node:fs/promises"
import { join } from "node:path"

import { type TrackerRequest, TrackerTicket } from "@chatgpt-mod/protocol"
import { Effect, Schema, Semaphore } from "effect"

import { digest } from "./persistence/digest.ts"
import { publishStorageFile, readStorageFile } from "./storage-files.ts"
import { corrupt, unavailable } from "./tracker-files.ts"
import { githubApi, type runGh } from "./tracker-gh.ts"
import type { Mutation } from "./tracker-local.ts"

const invalid = () => "InvalidRequest" as const
const uncertain = () => "Unconfirmed" as const
const positive = (text: string) => /^[1-9]\d*$/u.test(text) && Number.isSafeInteger(Number(text))
const json = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))
const array = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Schema.Unknown)))
const isPr = Schema.is(
  Schema.Struct({ pull_request: Schema.Record(Schema.String, Schema.Unknown) }),
)

const issue = Schema.decodeUnknownEffect(
  Schema.Struct({
    number: Schema.Int.check(Schema.isGreaterThan(0)),
    title: TrackerTicket.fields.title.check(Schema.makeFilter((s) => s.isWellFormed())),
    body: Schema.NullOr(
      TrackerTicket.fields.body.check(Schema.makeFilter((s) => s.isWellFormed())),
    ),
    state: TrackerTicket.fields.state,
    updated_at: Schema.String.check(
      Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/u),
      Schema.makeFilter((s) => Number.isFinite(Date.parse(s))),
    ),
    html_url: TrackerTicket.fields.url,
    pull_request: Schema.optionalKey(Schema.Never),
  }),
)

const decodeIssue = (repo: string, value: unknown, expected?: string) =>
  Effect.gen(function* () {
    if (isPr(value)) return yield* Effect.fail(invalid())
    const data = yield* issue(value).pipe(Effect.mapError(corrupt))
    const { title, state, html_url: url, updated_at: updated } = data
    const id = String(data.number)
    if (
      !positive(id) ||
      (expected !== undefined && expected !== id) ||
      url === undefined ||
      url.toLowerCase() !== `https://github.com/${repo}/issues/${id}`
    )
      return yield* Effect.fail(corrupt())
    const body = data.body ?? ""
    const version = digest(repo, id, updated, title, body, state)
    return { id, title, body, state, version, url }
  })

const list = (run: typeof runGh, repo: string, cursor: string | null) =>
  Effect.gen(function* () {
    const page = cursor ?? "1"
    if (!positive(page) || !Number.isSafeInteger(Number(page) + 1))
      return yield* Effect.fail(invalid())
    const path = `repos/${repo}/issues?state=all&sort=created&direction=asc&per_page=50&page=${page}`
    const { body, next } = yield* githubApi(run, "GET", path)
    const items = yield* array(body).pipe(Effect.mapError(corrupt))
    if (items.length > 50) return yield* Effect.fail(corrupt())
    const tickets = yield* Effect.forEach(
      items.filter((item) => !isPr(item)),
      (item) => decodeIssue(repo, item),
    )
    if (new Set(tickets.map(({ id }) => id)).size !== tickets.length)
      return yield* Effect.fail(corrupt())
    // Never follow a remote URL. A page containing only PRs may still have a successor.
    return { _tag: "Page", tickets, nextCursor: next ? String(Number(page) + 1) : null } as const
  })

const load = (run: typeof runGh, repo: string, id: string) =>
  Effect.gen(function* () {
    const { body, etag } = yield* githubApi(run, "GET", `repos/${repo}/issues/${id}`)
    const value = yield* json(body).pipe(Effect.mapError(corrupt))
    const ticket = yield* decodeIssue(repo, value, id)
    return { ticket, etag }
  })

const repository = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ full_name: Schema.String })),
)

const preflight = (run: typeof runGh, repo: string, request: Mutation) =>
  Effect.gen(function* () {
    // Detect a missing connector or a repository redirect before handing over a new issue.
    if (request._tag === "Create") {
      const { body } = yield* githubApi(run, "GET", `repos/${repo}`)
      const data = yield* repository(body).pipe(Effect.mapError(corrupt))
      if (data.full_name.toLowerCase() !== repo) return yield* Effect.fail("Conflict" as const)
      return
    }
    const { ticket, etag } = yield* load(run, repo, request.id)
    if (ticket.version !== request.version) return yield* Effect.fail("Conflict" as const)
    return { etag, ticket }
  })

const receipt = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      fingerprint: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u)),
      id: Schema.NullOr(Schema.String),
    }),
  ),
)

const encode = (fingerprint: string, id: string | null) =>
  new TextEncoder().encode(JSON.stringify({ fingerprint, id }))

/** Reserve durably before sending. Even a crash after a successful POST cannot replay it. */
const reserve = (file: string, fingerprint: string) =>
  Effect.tryPromise({
    try: async () => {
      const handle = await open(file, "wx", 0o600)
      try {
        await handle.writeFile(encode(fingerprint, null))
        await handle.sync()
      } finally {
        await handle.close()
      }
    },
    catch: unavailable,
  })

const matches = (ticket: TrackerTicket, request: Mutation) =>
  ticket.title === request.title &&
  ticket.body === request.body &&
  ticket.state === (request._tag === "Create" ? "open" : request.state)

const replay = (
  run: typeof runGh,
  repo: string,
  text: string,
  fingerprint: string,
  request: Mutation,
) =>
  Effect.gen(function* () {
    const saved = yield* receipt(text).pipe(Effect.mapError(corrupt))
    if (saved.fingerprint !== fingerprint) return yield* Effect.fail("Conflict" as const)
    if (saved.id === null) return yield* Effect.fail(uncertain())
    if (!positive(saved.id) || (request._tag === "Update" && request.id !== saved.id))
      return yield* Effect.fail(corrupt())
    const { ticket } = yield* load(run, repo, saved.id)
    if (request._tag === "Update" && !matches(ticket, request))
      return yield* Effect.fail("Conflict" as const)
    return { _tag: "Saved", ticket } as const
  })

const remoteLock = Semaphore.makeUnsafe(1)
const mutate = (run: typeof runGh, folder: string, repo: string, request: Mutation) =>
  Effect.gen(function* () {
    const { title, body } = request
    const update = request._tag === "Update"
    const key = update
      ? digest(repo, "update", request.id, request.version)
      : digest(repo, "create", request.requestId)
    const file = join(folder, key + ".json")
    const state = update ? request.state : "open"
    const fingerprint = digest(key, title, body, state)
    const saved = yield* readStorageFile(file)
    if (saved !== undefined) return yield* replay(run, repo, saved, fingerprint, request)
    const current = yield* preflight(run, repo, request)
    // An unchanged PATCH can consume the receipt for a version that never changes.
    if (current !== undefined && matches(current.ticket, request))
      return { _tag: "Saved", ticket: current.ticket } as const
    yield* reserve(file, fingerprint)
    const path = `repos/${repo}/issues` + (update ? "/" + request.id : "")
    const payload = update ? { title, body, state } : { title, body }
    const response = yield* githubApi(
      run,
      update ? "PATCH" : "POST",
      path,
      payload,
      current?.etag,
    ).pipe(
      Effect.tapError((code) =>
        code === "Unconfirmed"
          ? Effect.void
          : Effect.tryPromise({ try: () => unlink(file), catch: uncertain }),
      ),
    )
    const value = yield* json(response.body).pipe(Effect.mapError(uncertain))
    const ticket = yield* decodeIssue(repo, value, update ? request.id : undefined).pipe(
      Effect.mapError(uncertain),
    )
    if (!matches(ticket, request)) return yield* Effect.fail(uncertain())
    yield* publishStorageFile(file, encode(fingerprint, ticket.id)).pipe(Effect.mapError(uncertain))
    return { _tag: "Saved", ticket } as const
  })

export const github = (
  run: typeof runGh,
  folder: string,
  repo: string,
  request: TrackerRequest,
) => {
  if (request._tag === "List") return list(run, repo.toLowerCase(), request.cursor)
  if (request._tag === "Update" && !positive(request.id)) return Effect.fail(invalid())
  return mutate(run, folder, repo.toLowerCase(), request).pipe(
    Effect.uninterruptible,
    Semaphore.withPermit(remoteLock),
  )
}
