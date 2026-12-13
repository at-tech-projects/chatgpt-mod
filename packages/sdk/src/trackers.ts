import { PluginContext } from "@chatgpt-mod/runtime"
import { Context, Effect, Option, Schema } from "effect"

const Text = Schema.String.check(Schema.makeFilter((s) => s.isWellFormed()))
const Id = Text.check(
  Schema.isBetweenLength(1, 512),
  Schema.isTrimmed(),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
)
export const TrackerSource = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("sqlite") }),
  Schema.Struct({ kind: Schema.Literal("markdown") }),
  Schema.Struct({
    kind: Schema.Literal("github"),
    repo: Schema.String.check(
      Schema.isMaxLength(140),
      Schema.isPattern(
        /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\/(?!\.{1,2}$)[a-zA-Z0-9_.-]{1,100}$/u,
      ),
    ),
  }),
])
export type TrackerSource = typeof TrackerSource.Type

/** Source identity within a project. */
export const trackerSourceKey = (source: TrackerSource): string =>
  source.kind === "github" ? "github/" + source.repo.toLowerCase() : source.kind

const Content = {
  title: Text.check(
    Schema.isBetweenLength(1, 256),
    Schema.isPattern(/^[^\p{Cc}]+$/u),
    Schema.isPattern(/\S/u),
  ),
  body: Text.check(
    Schema.isMaxLength(65_536),
    Schema.makeFilter((s) => !s.includes("\0")),
  ),
}
const Fields = { id: Id, ...Content, state: Schema.Literals(["open", "closed"]), version: Id }
export const TrackerTicket = Schema.Struct({
  ...Fields,
  url: Schema.optionalKey(
    Schema.String.check(
      Schema.isMaxLength(512),
      Schema.isPattern(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues\/[1-9]\d*$/u),
    ),
  ),
})
export type TrackerTicket = typeof TrackerTicket.Type

const Code = Schema.Literals([
  "InvalidRequest",
  "PermissionDenied",
  "Unavailable",
  "Conflict",
  "Unconfirmed",
  "Corrupt",
  "Unsupported",
])
export class TrackerError extends Schema.TaggedError<
  TrackerError,
  { readonly brand: unique symbol }
>()("TrackerError", { code: Code }) {}

const Target = Schema.Struct({
  plugin: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/u), Schema.isMaxLength(120)),
  projectId: Id,
  source: TrackerSource,
})
const Create = Schema.Struct({ ...Content, requestId: Id })
const Command = Schema.Union([
  Schema.TaggedStruct("List", { cursor: Schema.NullOr(Id) }),
  Schema.TaggedStruct("Create", Create.fields),
  Schema.TaggedStruct("Update", Fields),
])
type Request = typeof Target.Type & typeof Command.Type
type Host = (request: Request) => Effect.Effect<unknown, TrackerError>
const send = Symbol("trackers")

/** Inject Trackers and open a client during setup. Only the host supplies the transport. */
export class Trackers extends Context.Service<Trackers, { readonly [send]: Host }>()(
  "@chatgpt-mod/sdk/Trackers",
) {
  static fromHost(host: Host): Trackers["Service"] {
    return { [send]: host }
  }
}

const strict = { onExcessProperty: "error" } as const
const decodeTarget = Schema.decodeUnknownOption(Target, strict)
const decodeReply = Schema.decodeUnknownEffect(
  Schema.Union([
    Schema.TaggedStruct("Error", { code: Code }),
    Schema.TaggedStruct("Saved", { ticket: TrackerTicket }),
    Schema.TaggedStruct("Page", {
      tickets: Schema.Array(TrackerTicket).check(Schema.isMaxLength(100)),
      nextCursor: Schema.NullOr(Id),
    }),
  ]),
  strict,
)

const failure = (code: TrackerError["code"]) => new TrackerError({ code })
const maxTickets = 10_000
const validIds = Schema.is(Schema.Array(Id).check(Schema.isMaxLength(maxTickets)))

const transport = (host: Host, target: Option.Option<typeof Target.Type>) => {
  const matchesSource = ({ id, url }: TrackerTicket) =>
    url === undefined ||
    (typeof url === "string" &&
      Option.isSome(target) &&
      target.value.source.kind === "github" &&
      url.toLowerCase() ===
        `https://github.com/${target.value.source.repo.toLowerCase()}/issues/${id}`)

  const request = (command: typeof Command.Type) =>
    Effect.gen(function* () {
      if (Option.isNone(target) || !Schema.is(Command)(command))
        return yield* failure("InvalidRequest")
      const raw = yield* host({ ...target.value, source: { ...target.value.source }, ...command })
      const reply = yield* decodeReply(raw).pipe(
        Effect.mapError(() => failure(command._tag === "List" ? "Unavailable" : "Unconfirmed")),
      )
      if (reply._tag === "Error") return yield* failure(reply.code)
      return reply
    })

  return { request, matchesSource }
}

const bind = (host: Host, target: Option.Option<typeof Target.Type>) => {
  const { request, matchesSource } = transport(host, target)
  const save = (command: Exclude<typeof Command.Type, { _tag: "List" }>) =>
    Effect.gen(function* () {
      const reply = yield* request(command)
      if (reply._tag !== "Saved" || !matchesSource(reply.ticket))
        return yield* failure("Unconfirmed")
      const { ticket } = reply
      if (
        command._tag === "Update" &&
        (ticket.id !== command.id ||
          ticket.title !== command.title ||
          ticket.body !== command.body ||
          ticket.state !== command.state)
      ) {
        return yield* failure("Unconfirmed")
      }
      return ticket
    })

  const list = (cursor: string | null = null) =>
    Effect.gen(function* () {
      const page = yield* request({ _tag: "List", cursor })
      if (
        page._tag !== "Page" ||
        (cursor !== null && page.nextCursor === cursor) ||
        !page.tickets.every(matchesSource) ||
        new Set(page.tickets.map(({ id }) => id)).size !== page.tickets.length
      ) {
        return yield* failure("Unavailable")
      }
      return { tickets: page.tickets, nextCursor: page.nextCursor }
    })

  return {
    list,
    byIds: (ids: readonly string[]) => byIds(list, ids),
    create: ({ title, body, requestId }: typeof Create.Type) =>
      save({ _tag: "Create", title, body, requestId }),
    update: (ticket: TrackerTicket): Effect.Effect<TrackerTicket, TrackerError> => {
      if (!matchesSource(ticket)) return Effect.fail(failure("InvalidRequest"))
      const { id, version, title, body, state } = ticket
      return save({ _tag: "Update", id, version, title, body, state })
    },
  }
}

type Page = { readonly tickets: readonly TrackerTicket[]; readonly nextCursor: string | null }

/** Read fresh pages in this scope. Never report a partial scan as missing tickets. */
const byIds = (
  list: (cursor: string | null) => Effect.Effect<Page, TrackerError>,
  ids: readonly string[],
): Effect.Effect<readonly TrackerTicket[], TrackerError> => {
  if (!validIds(ids)) return Effect.fail(failure("InvalidRequest"))
  const wanted = new Set(ids)
  return Effect.gen(function* () {
    const found = new Map<string, TrackerTicket>()
    const seen = new Set<string | null>()
    let cursor: string | null = null
    let scanned = 0
    while (found.size < wanted.size) {
      if (seen.has(cursor) || seen.size >= 200 || scanned >= maxTickets)
        return yield* failure("Unavailable")
      seen.add(cursor)
      const page: Page = yield* list(cursor)
      scanned += page.tickets.length
      if (scanned > maxTickets) return yield* failure("Unavailable")
      for (const ticket of page.tickets) {
        if (wanted.has(ticket.id)) found.set(ticket.id, ticket)
      }
      cursor = page.nextCursor
      if (cursor === null) break
    }
    return [...wanted].flatMap((id) => found.get(id) ?? [])
  })
}

/** Capture the owner and copy the source once, even if the project's settings later change. */
export const openTracker = (projectId: string, source: TrackerSource) =>
  Effect.gen(function* () {
    const service = yield* Trackers
    const owner = yield* PluginContext
    return bind(service[send], decodeTarget({ plugin: owner.id, projectId, source }))
  })
