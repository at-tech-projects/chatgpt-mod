import type { SessionSurfaces, Slots } from "@chatgpt-mod/sdk"
import { Effect, Schema } from "effect"

import type { Witness } from "./behavior.ts"
import { observeChatWitness } from "./chat-witness.tsx"
import { observeHeaderWitness } from "./header-witness.tsx"
import { type ConformanceContext, runConformance } from "./run.ts"

interface Services {
  readonly slots: Slots["Service"]
  readonly surfaces: SessionSurfaces["Service"]
}

interface Campaign {
  readonly takeTurns: () => Effect.Effect<Witness["turns"]>
  readonly activeChat: () => string | null
  readonly chatId: string | undefined
  readonly messageId: string | undefined
}

class TargetMismatch extends Schema.TaggedError<
  TargetMismatch,
  { readonly brand: unique symbol }
>()("TargetMismatch", {
  message: Schema.String,
}) {}

/** Consume a single campaign while A is still visible, before any navigation to home or settings. */
export const collectWitness = (
  ctx: Pick<ConformanceContext, "doc" | "profile">,
  campaign: Campaign,
  services: Services,
) =>
  Effect.gen(function* () {
    const { doc, profile } = ctx
    const turns = yield* campaign.takeTurns()
    const chatId = turns === undefined ? campaign.chatId : campaign.activeChat()
    const changed = () =>
      chatId !== undefined &&
      (profile.activeChat(doc) !== chatId || campaign.activeChat() !== chatId)
    if (
      chatId === null ||
      changed() ||
      (campaign.chatId !== undefined && campaign.chatId !== chatId)
    ) {
      return yield* new TargetMismatch({ message: "isolated qualification chat mismatch" })
    }
    const chat: Witness =
      chatId === undefined
        ? { source: "observed" }
        : yield* observeChatWitness({
            doc,
            profile,
            ...services,
            chatId,
            ...(campaign.messageId === undefined ? {} : { messageId: campaign.messageId }),
          })
    if (changed())
      return yield* new TargetMismatch({ message: "test chat changed during chat observation" })
    const header = yield* observeHeaderWitness(doc, profile, services.slots)
    if (changed())
      return yield* new TargetMismatch({ message: "test chat changed during qualification" })
    return {
      ...chat,
      ...(header === undefined ? {} : { header }),
      ...(turns === undefined ? {} : { testChat: "A" as const, turns }),
    } satisfies Witness
  })

export const runStrictConformance = (
  ctx: ConformanceContext,
  campaign: Campaign,
  services: Services,
) =>
  Effect.gen(function* () {
    yield* ctx.scenes.ready
    const witness = yield* collectWitness(ctx, campaign, services)
    return yield* runConformance({ ...ctx, witness, scenes: { ...ctx.scenes, ready: Effect.void } })
  })
