import { Context, Effect, Schema } from "effect"
import type { Scope } from "effect"

import type { Support } from "../composer/service.ts"

/**
 * Advanced level: the Codex engine's app-server JSON-RPC protocol (codex app-server
 * generate-json-schema). Prefer the high-level services (Conversation, Composer, Workspace,
 * AgentSettings); this level follows the protocol version of the Codex build.
 */
export class AppServerError extends Schema.TaggedError<
  AppServerError,
  { readonly brand: unique symbol }
>()("AppServerError", { method: Schema.String, message: Schema.String }) {}

export class AppServer extends Context.Service<
  AppServer,
  {
    /** Sends a request to the app-server of this window and waits for its result. */
    readonly request: (method: string, params: unknown) => Effect.Effect<unknown, AppServerError>
    /** Listens to server notifications of `method` until the scope closes. */
    readonly notifications: (
      method: string,
      listener: (params: unknown) => void,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * Rewrites the params of requests the app sends for `method` until the scope closes.
     * Interceptors run in registration order; one that fails or times out is skipped.
     */
    readonly interceptRequests: (
      method: string,
      transform: (params: unknown) => unknown,
    ) => Effect.Effect<Support, never, Scope.Scope>
  }
>()("@chatgpt-mod/sdk/AppServer") {}

const Nullable = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema)

/** Thread (= chat) as returned by thread/list and thread/read; fields used by the SDK. */
const Thread = Schema.Struct({
  id: Schema.String,
  name: Nullable(Schema.String),
  preview: Schema.String,
  projectId: Schema.optionalKey(Nullable(Schema.String)),
  cwd: Schema.String,
  updatedAt: Schema.Finite,
  model: Nullable(Schema.String),
  /**
   * Provider of the thread, for example "openai" for the built-in provider. Absent from builds
   * that do not report it. The value alone does not tell whether openai_base_url redirects it.
   */
  modelProvider: Schema.optionalKey(Nullable(Schema.String)),
  reasoningEffort: Nullable(Schema.String),
  status: Schema.Struct({ type: Schema.String }),
})

const Model = Schema.Struct({
  id: Schema.String,
  model: Schema.String,
  displayName: Schema.String,
  hidden: Schema.Boolean,
  supportedReasoningEfforts: Schema.Array(Schema.Struct({ reasoningEffort: Schema.String })),
  defaultReasoningEffort: Nullable(Schema.String),
  serviceTiers: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
})

const Project = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  roots: Schema.Array(Schema.Struct({ path: Schema.String })),
})

/** Thread settings (thread/read, thread/settings/updated). */
const ThreadSettings = Schema.Struct({
  model: Schema.String,
  effort: Nullable(Schema.String),
  serviceTier: Nullable(Schema.String),
  approvalPolicy: Schema.Unknown,
  sandboxPolicy: Schema.Unknown,
})

const page = <S extends Schema.Top>(item: S) =>
  Schema.Struct({ data: Schema.Array(item), nextCursor: Nullable(Schema.String) })

/** Schemas of the protocol shapes the SDK understands (subset of app-server v2). */
export const AppServerSchemas = { Thread, Model, Project, ThreadSettings, page }

const ThreadPage = page(Thread)
const ModelPage = page(Model)
const ProjectPage = page(Project)
const ThreadRead = Schema.Struct({ thread: Thread })

export interface AppServerParams {
  readonly "thread/list": {
    readonly limit?: number
    readonly cursor?: string | null
    readonly archived?: boolean
    readonly searchTerm?: string | null
    readonly sortKey?: "created_at" | "updated_at" | "recency_at"
  }
  readonly "thread/read": { readonly threadId: string; readonly includeTurns?: boolean }
  readonly "model/list": { readonly limit?: number; readonly includeHidden?: boolean }
  readonly "project/list": { readonly limit?: number; readonly cursor?: string | null }
}

export interface AppServerResults {
  readonly "thread/list": typeof ThreadPage.Type
  readonly "thread/read": typeof ThreadRead.Type
  readonly "model/list": typeof ModelPage.Type
  readonly "project/list": typeof ProjectPage.Type
}

export type AppServerMethod = keyof AppServerResults

const decoders: {
  readonly [M in AppServerMethod]: (
    raw: unknown,
  ) => Effect.Effect<AppServerResults[M], Schema.SchemaError>
} = {
  "thread/list": Schema.decodeUnknownEffect(ThreadPage),
  "thread/read": Schema.decodeUnknownEffect(ThreadRead),
  "model/list": Schema.decodeUnknownEffect(ModelPage),
  "project/list": Schema.decodeUnknownEffect(ProjectPage),
}

/** Typed request (inject `AppServer`): `callAppServer("thread/list", { limit: 5 })`. */
export const callAppServer = <M extends AppServerMethod>(method: M, params: AppServerParams[M]) =>
  Effect.gen(function* () {
    const server = yield* AppServer
    const raw = yield* server.request(method, params)
    const decode = decoders[method]
    return yield* decode(raw).pipe(
      Effect.mapError((error) => new AppServerError({ method, message: error.message })),
    )
  })
