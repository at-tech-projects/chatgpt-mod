import {
  type AppServer,
  type ChatWorkflow,
  type GoalChange,
  type PendingPrompt,
  ReviewScope,
  SessionGoal,
  type SessionWorkflow,
  SessionWorkflowError,
} from "@chatgpt-mod/sdk"
import { Effect, Option, Schema } from "effect"

const Id = Schema.String.check(Schema.isPattern(/\S/u))
const Item = Schema.Struct({
  id: Id,
  clientUserMessageId: Id,
  input: Schema.Array(
    Schema.Struct({
      type: Schema.String,
      text: Schema.optionalKey(Schema.String),
      text_elements: Schema.optionalKey(Schema.Array(Schema.Unknown)),
    }),
  ),
})
const Submission = Schema.Struct({ queuedSubmission: Item })
const Page = Schema.Struct({ data: Schema.Array(Item), nextCursor: Schema.NullOr(Schema.String) })
const Turn = Schema.Struct({ id: Id })
const GoalUpdate = Schema.Struct({ threadId: Id, goal: SessionGoal })
const Changed = Schema.Struct({ threadId: Id })

const invalid = (message: string) => new SessionWorkflowError({ reason: "invalid", message })
const incompatible = (method: string) =>
  new SessionWorkflowError({ reason: "incompatible", message: `Unexpected response for ${method}` })

const toPending = (item: typeof Item.Type): PendingPrompt => ({
  id: item.id,
  clientId: item.clientUserMessageId,
  text: item.input.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("\n"),
  rich:
    item.input.length !== 1 ||
    item.input.some(
      (part) =>
        part.type !== "text" || part.text === undefined || (part.text_elements?.length ?? 0) > 0,
    ),
})

const input = (text: string) => [{ type: "text", text, text_elements: [] }]

const requestFor =
  (server: AppServer["Service"], threadId: string) =>
  <A>(method: string, fields: Readonly<Record<string, unknown>>, schema: Schema.Decoder<A>) =>
    Effect.gen(function* () {
      if (!threadId.trim()) return yield* invalid("Missing chat id")
      const data = yield* server
        .request(method, { ...fields, threadId })
        .pipe(
          Effect.mapError(
            () => new SessionWorkflowError({ reason: "unavailable", message: `${method} failed` }),
          ),
        )
      return yield* Schema.decodeUnknownEffect(schema)(data).pipe(
        Effect.mapError(() => incompatible(method)),
      )
    })

type Request = ReturnType<typeof requestFor>

const checkGoal = (id: string, goal: SessionGoal) =>
  goal.threadId === id ? Effect.succeed(goal) : Effect.fail(incompatible("goal scope"))

const goalFor = (request: Request, id: string): ChatWorkflow["goal"] => ({
  read: () =>
    request("thread/goal/get", {}, Schema.Struct({ goal: Schema.NullOr(SessionGoal) })).pipe(
      Effect.flatMap(({ goal }) => (goal === null ? Effect.succeed(null) : checkGoal(id, goal))),
    ),
  change: ({ objective, status, tokenBudget }: GoalChange) =>
    Effect.gen(function* () {
      if (objective === undefined && status === undefined && tokenBudget === undefined) {
        return yield* invalid("Empty goal change")
      }
      if (objective !== undefined && !objective.trim()) return yield* invalid("Empty objective")
      if (
        typeof tokenBudget === "number" &&
        (!Number.isSafeInteger(tokenBudget) || tokenBudget < 1)
      ) {
        return yield* invalid("Invalid token budget")
      }
      // A plugin must never impersonate a manual user decision.
      const fields = {
        origin: "automatic",
        ...(objective === undefined ? {} : { objective }),
        ...(status === undefined ? {} : { status }),
        ...(tokenBudget === undefined ? {} : { tokenBudget }),
      }
      const result = yield* request("thread/goal/set", fields, Schema.Struct({ goal: SessionGoal }))
      return yield* checkGoal(id, result.goal)
    }),
  clear: () =>
    request(
      "thread/goal/clear",
      { origin: "automatic" },
      Schema.Struct({ cleared: Schema.Boolean }),
    ).pipe(Effect.map(({ cleared }) => cleared)),
})

const queuePrompts = (request: Request): Pick<ChatWorkflow["queue"], "list" | "add" | "edit"> => ({
  list: (cursor) =>
    request("thread/queue/list", cursor === undefined ? {} : { cursor }, Page).pipe(
      Effect.map(({ data, nextCursor }) => ({ items: data.map(toPending), nextCursor })),
    ),
  add: (text, clientId) =>
    !text.trim() || !clientId.trim()
      ? Effect.fail(invalid("Expected text and a stable submission id"))
      : request(
          "thread/queue/add",
          { input: input(text), clientUserMessageId: clientId },
          Submission,
        ).pipe(
          Effect.flatMap(({ queuedSubmission }) =>
            queuedSubmission.clientUserMessageId === clientId
              ? Effect.succeed(toPending(queuedSubmission))
              : Effect.fail(incompatible("queue add")),
          ),
        ),
  edit: (item, text) =>
    item.rich || !text.trim() || !item.id.trim()
      ? Effect.fail(invalid("Only plain text prompts can be edited"))
      : request(
          "thread/queue/update",
          { queuedSubmissionId: item.id, input: input(text) },
          Submission,
        ).pipe(
          Effect.flatMap(({ queuedSubmission }) =>
            queuedSubmission.id === item.id &&
            queuedSubmission.clientUserMessageId === item.clientId
              ? Effect.succeed(toPending(queuedSubmission))
              : Effect.fail(incompatible("queue edit")),
          ),
        ),
})

const queueFor = (request: Request): ChatWorkflow["queue"] => ({
  ...queuePrompts(request),
  remove: (id) =>
    id.trim().length === 0
      ? Effect.fail(invalid("Missing queue id"))
      : request(
          "thread/queue/delete",
          { queuedSubmissionId: id },
          Schema.Struct({ deleted: Schema.Boolean }),
        ).pipe(Effect.map(({ deleted }) => deleted)),
  reorder: (ids) =>
    ids.length === 0 || ids.some((id) => !id.trim()) || new Set(ids).size !== ids.length
      ? Effect.fail(invalid("Expected distinct queue ids"))
      : request("thread/queue/reorder", { queuedSubmissionIds: ids }, Schema.Struct({})).pipe(
          Effect.asVoid,
        ),
  start: (id) =>
    id.trim().length === 0
      ? Effect.fail(invalid("Missing queue id"))
      : request(
          "thread/queue/start",
          { queuedSubmissionId: id },
          Schema.Struct({ turn: Turn }),
        ).pipe(Effect.map(({ turn }) => turn.id)),
})

const watchFor =
  (server: AppServer["Service"], chat: string): ChatWorkflow["watch"] =>
  (notify) =>
    Effect.gen(function* () {
      yield* server.notifications("thread/goal/updated", (raw) => {
        const result = Schema.decodeUnknownOption(GoalUpdate)(raw)
        if (
          Option.isSome(result) &&
          result.value.threadId === chat &&
          result.value.goal.threadId === chat
        ) {
          notify({ kind: "goal", value: result.value.goal })
        }
      })
      for (const method of ["thread/goal/cleared", "thread/queue/changed"]) {
        yield* server.notifications(method, (raw) => {
          const result = Schema.decodeUnknownOption(Changed)(raw)
          if (Option.isSome(result) && result.value.threadId === chat) {
            notify(
              method === "thread/queue/changed" ? { kind: "queue" } : { kind: "goal", value: null },
            )
          }
        })
      }
    })

const reviewTarget = (scope: ReviewScope) =>
  scope.type === "commit" ? { type: scope.type, sha: scope.sha, title: scope.title ?? null } : scope

/** Experimental server operations fail explicitly on builds that do not support them. */
export const makeSessionWorkflow = (server: AppServer["Service"]): SessionWorkflow["Service"] => ({
  forChat: (chatId) => {
    const request = requestFor(server, chatId)
    return {
      goal: goalFor(request, chatId),
      queue: queueFor(request),
      watch: watchFor(server, chatId),
      preparePlan: (markdown) =>
        markdown.trim().length === 0
          ? Effect.fail(invalid("Empty plan"))
          : request("thread/prepareApprovedPlan", { markdown }, Schema.Struct({ prompt: Id })).pipe(
              Effect.map(({ prompt }) => prompt),
            ),
      review: (scope) =>
        Schema.decodeEffect(ReviewScope, { onExcessProperty: "error" })(scope).pipe(
          Effect.mapError(() => invalid("Invalid review target")),
          Effect.flatMap((target) =>
            request(
              "review/start",
              { target: reviewTarget(target) },
              Schema.Struct({
                reviewThreadId: Schema.Literal(chatId),
                turn: Turn,
              }),
            ),
          ),
          Effect.map(({ reviewThreadId, turn }) => ({
            chatId: reviewThreadId,
            rootTurnId: turn.id,
          })),
        ),
    }
  },
})
