import {
  type AppServer,
  AppServerSchemas,
  makeDelegationPolicy,
  SessionError,
  type Sessions,
  type Worktrees,
} from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import { protectSessions } from "./session-protection.ts"
import { toolGuard } from "./session-tool-guard.ts"
import { sessionEvents } from "./sessions-events.ts"
import {
  agentQuery,
  Children,
  Create,
  Descendants,
  Empty,
  encodeMode,
  Fork,
  FullTurn,
  History,
  Id,
  LoadedPage,
  LoadedQuery,
  ModelsQuery,
  Presets,
  Query,
  Read,
  Resume,
  Resumed,
  Start,
  Steer,
  Thread,
  ThreadPage,
  toMode,
  toThread,
  toTurn,
  TurnPage,
  TurnsQuery,
} from "./sessions-protocol.ts"
import { settings } from "./sessions-settings.ts"

const ThreadRef = Schema.Struct({ threadId: Id })
const TurnRef = Schema.Struct({ threadId: Id, turnId: Id })
const Revert = Schema.Struct({ threadId: Id, beforeTurnId: Id })
const Opened = Schema.Struct({ thread: Thread })
const openedThread = Effect.map(({ thread }: typeof Opened.Type) => toThread(thread))
const Started = Schema.Struct({ turn: FullTurn })
const Steered = Schema.Struct({ turnId: Id })
const Models = AppServerSchemas.page(AppServerSchemas.Model)

const incompatible = (method: string) =>
  new SessionError({ reason: "incompatible", message: `Unexpected result for ${method}` })

const requestFor =
  (server: AppServer["Service"]) =>
  <P, A>(
    method: string,
    input: Schema.Decoder<P>,
    params: unknown,
    output: Schema.Decoder<A>,
    encode: (value: P) => unknown = (value) => value,
  ) =>
    Effect.gen(function* () {
      const checked = yield* Schema.decodeUnknownEffect(input, { onExcessProperty: "error" })(
        params,
      ).pipe(
        Effect.mapError(
          () => new SessionError({ reason: "invalid", message: `Invalid input for ${method}` }),
        ),
      )
      const raw = yield* server
        .request(method, encode(checked))
        .pipe(
          Effect.mapError(
            () => new SessionError({ reason: "unavailable", message: `${method} failed` }),
          ),
        )
      return yield* Schema.decodeUnknownEffect(output)(raw).pipe(
        Effect.mapError(() => incompatible(method)),
      )
    })

export type Request = ReturnType<typeof requestFor>

const sameThread =
  (method: string, id: string) =>
  <A extends typeof Opened.Type>(value: A) =>
    value.thread.id === id ? Effect.succeed(value) : Effect.fail(incompatible(method))

const openThreads = (
  request: Request,
): Pick<Sessions["Service"], "create" | "read" | "resume" | "fork" | "unarchive" | "revert"> => ({
  create: (options = {}) => request("thread/start", Create, options, Opened).pipe(openedThread),
  read: (threadId, options) =>
    request("thread/read", Read, { ...options, threadId }, Opened).pipe(
      Effect.flatMap(sameThread("thread/read", threadId)),
      openedThread,
    ),
  resume: (threadId, options) =>
    request("thread/resume", Resume, { ...options, threadId }, Resumed).pipe(
      Effect.flatMap(sameThread("thread/resume", threadId)),
      Effect.map(({ thread, collaborationMode, ...cursors }) => ({
        ...cursors,
        thread: toThread(thread),
        collaborationMode:
          collaborationMode === null || collaborationMode === undefined
            ? null
            : toMode(collaborationMode),
      })),
    ),
  fork: (threadId, options) =>
    request("thread/fork", Fork, { ...options, threadId }, Opened, (params) =>
      params.ephemeral === true ? { ...params, excludeTurns: true } : params,
    ).pipe(
      Effect.flatMap(({ thread }) =>
        thread.forkedFromId === threadId && thread.id !== threadId
          ? Effect.succeed(toThread(thread))
          : Effect.fail(incompatible("thread/fork")),
      ),
    ),
  unarchive: (threadId) =>
    request("thread/unarchive", ThreadRef, { threadId }, Opened).pipe(
      Effect.flatMap(sameThread("thread/unarchive", threadId)),
      openedThread,
    ),
  revert: (threadId, beforeTurnId) =>
    request("thread/revert", Revert, { threadId, beforeTurnId }, History).pipe(
      Effect.flatMap(sameThread("thread/revert", threadId)),
      Effect.map(({ thread, ...cursors }) => ({ ...cursors, thread: toThread(thread) })),
    ),
})

const maxParentReads = 64
const verifyDescendants =
  (ancestorId: string, read: Sessions["Service"]["read"]) => (page: typeof ThreadPage.Type) =>
    Effect.gen(function* () {
      const data = page.data.map(toThread)
      const listed = new Map(data.map((thread) => [thread.id, thread]))
      const invalid = Effect.fail(incompatible("thread/list"))
      if (listed.has(ancestorId) || listed.size !== data.length) return yield* invalid
      // Cache a path only after it reaches the ancestor or another verified path.
      const verified = new Set([ancestorId])
      let reads = 0
      for (const thread of data) {
        const path = new Set<string>()
        let id = thread.id
        while (!verified.has(id)) {
          if (path.has(id)) return yield* invalid
          path.add(id)
          const cached = listed.get(id)
          if (cached === undefined) reads++
          if (reads > maxParentReads) return yield* invalid
          const node = cached ?? (yield* read(id))
          if (node.parentThreadId === null || node.forkedFromId !== null) return yield* invalid
          id = node.parentThreadId
        }
        for (const member of path) verified.add(member)
      }
      return { ...page, data }
    })

const input = (text: string) => [{ type: "text", text, text_elements: [] }]

const encodeSteer = ({ text, ...rest }: typeof Steer.Type) => ({ ...rest, input: input(text) })

const encodeStart = ({ text, collaborationMode, ...rest }: typeof Start.Type) => ({
  ...rest,
  input: input(text),
  ...encodeMode(collaborationMode),
})

const turns = (
  request: Request,
): Pick<Sessions["Service"], "listTurns" | "startTurn" | "steerTurn" | "interruptTurn"> => ({
  listTurns: (threadId, options) =>
    request("thread/turns/list", TurnsQuery, { ...options, threadId }, TurnPage).pipe(
      Effect.map(({ data, ...page }) => ({ ...page, data: data.map(toTurn) })),
    ),
  startTurn: (threadId, text, options) =>
    request("turn/start", Start, { ...options, threadId, text }, Started, encodeStart).pipe(
      Effect.map(({ turn }) => toTurn(turn)),
    ),
  steerTurn: (threadId, expectedTurnId, text) =>
    request("turn/steer", Steer, { threadId, expectedTurnId, text }, Steered, encodeSteer).pipe(
      Effect.flatMap(({ turnId }) =>
        turnId === expectedTurnId
          ? Effect.succeed(turnId)
          : Effect.fail(incompatible("turn/steer")),
      ),
    ),
  interruptTurn: (threadId, turnId) =>
    request("turn/interrupt", TurnRef, { threadId, turnId }, Empty).pipe(Effect.asVoid),
})

const queries = (
  request: Request,
  read: Sessions["Service"]["read"],
): Pick<Sessions["Service"], "loaded" | "list" | "children" | "descendants"> => ({
  loaded: (pagination = {}) => request("thread/loaded/list", LoadedQuery, pagination, LoadedPage),
  list: (options = {}) =>
    request("thread/list", Query, options, ThreadPage).pipe(
      Effect.map(({ data, ...page }) => ({ ...page, data: data.map(toThread) })),
    ),
  children: (parentThreadId, options) =>
    request("thread/list", Children, { ...options, parentThreadId }, ThreadPage, agentQuery).pipe(
      Effect.flatMap(({ data, ...page }) =>
        data.every(
          (child) =>
            child.parentThreadId === parentThreadId &&
            child.id !== parentThreadId &&
            child.forkedFromId === null,
        )
          ? Effect.succeed({ ...page, data: data.map(toThread) })
          : Effect.fail(incompatible("thread/list")),
      ),
    ),
  descendants: (ancestorId, options) => {
    const params = { ...options, ancestorThreadId: ancestorId }
    return request("thread/list", Descendants, params, ThreadPage, agentQuery).pipe(
      Effect.flatMap(verifyDescendants(ancestorId, read)),
    )
  },
})

/** Desktop always supplies its shared policy, even when it has no exact build profile. */
export const makeSessions = (
  server: AppServer["Service"],
  policy?: ReturnType<typeof makeDelegationPolicy>,
  worktrees?: Worktrees["Service"],
): Sessions["Service"] => {
  const request = requestFor(server)
  const threads = openThreads(request)
  const actions = turns(request)
  return protectSessions(
    {
      ...threads,
      ...actions,
      ...(policy ?? makeDelegationPolicy()).protect(actions),
      ...settings(request, threads.read),
      ...queries(request, threads.read),
      archive: (threadId) =>
        request("thread/archive", ThreadRef, { threadId }, Empty).pipe(Effect.asVoid),
      compact: (threadId) =>
        request("thread/compact/start", ThreadRef, { threadId }, Empty).pipe(Effect.asVoid),
      models: (options = {}) => request("model/list", ModelsQuery, options, Models),
      collaborationModes: request("collaborationMode/list", Empty, {}, Presets).pipe(
        Effect.map(({ data }) =>
          data.map(({ reasoning_effort: effort, ...rest }) => ({ ...rest, effort })),
        ),
      ),
      onEvent: sessionEvents(server),
    },
    worktrees &&
      toolGuard(server, threads.read, worktrees, (threadId, text, options, policyFlags) =>
        request("turn/start", Start, { ...options, threadId, text }, Started, (checked) => ({
          ...encodeStart(checked),
          ...policyFlags,
        })).pipe(Effect.map(({ turn }) => toTurn(turn))),
      ),
  )
}
