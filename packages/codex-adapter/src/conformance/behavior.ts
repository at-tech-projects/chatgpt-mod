import { Effect, Equal, Schema } from "effect"

import type { BuildProfile } from "../profiles.ts"
import { type Check, check } from "./checks.ts"

const Header = Schema.Struct({
  hosts: Schema.Int,
  beforeList: Schema.Boolean,
  buttons: Schema.Int,
  focusable: Schema.Boolean,
})
const Chat = Schema.Literals(["A", "B", "child", "other"])
const Turn = Schema.Struct({
  chat: Chat,
  turn: Schema.Int,
  active: Schema.Boolean,
  origin: Schema.Literals(["user", "auxiliary"]),
})

/** The isolated driver binds A and M before observing anything. Never send real IDs or content. */
export const Witness = Schema.Struct({
  source: Schema.Literals(["replayed", "observed", "simulated"]),
  testChat: Schema.optionalKey(Chat),
  header: Schema.optionalKey(
    Schema.Struct({
      mounted: Header,
      rendered: Header,
      absent: Header,
      restored: Header,
      unloaded: Header,
      nativeRestored: Schema.Boolean,
      actions: Schema.Array(Schema.Int),
    }),
  ),
  message: Schema.optionalKey(
    Schema.Struct({
      chat: Chat,
      id: Schema.Literals(["M", "other"]),
      hosts: Schema.Int,
      /** Cumulative effects on this message before and after the click. */
      actions: Schema.Array(Schema.Int),
      remaining: Schema.Int,
    }),
  ),
  agent: Schema.optionalKey(
    Schema.Struct({
      chat: Chat,
      /** Before enabling, while replaced, after disabling, all on the same chat. */
      views: Schema.Array(Schema.Int),
      nativeVisible: Schema.Array(Schema.Boolean),
    }),
  ),
  turns: Schema.optionalKey(Schema.Array(Turn)),
})
export type Witness = typeof Witness.Type

const mounted = { hosts: 1, beforeList: true, buttons: 1, focusable: true }
const absent = { hosts: 0, beforeList: false, buttons: 0, focusable: false }
const message = { chat: "A", id: "M", hosts: 1, actions: [0, 1], remaining: 0 }
const agent = { chat: "A", views: [0, 1, 0], nativeVisible: [true, false, true] }
const turns = [
  { chat: "A", turn: 1, active: true, origin: "user" },
  { chat: "A", turn: 2, active: false, origin: "user" },
  { chat: "B", turn: 3, active: true, origin: "user" },
  { chat: "child", turn: 4, active: false, origin: "auxiliary" },
]

const skipped = (id: string, detail: string, fix: string): Check => ({
  id,
  status: "skipped",
  detail,
  fix,
})

/** A matching prefix is incomplete. A wrong target, extra event or wrong effect is a failure. */
const compareChat =
  (witness: Witness | undefined) =>
  (id: string, actual: unknown, expected: unknown, prefix: unknown, fix: string): Check => {
    if (witness?.testChat === undefined)
      return skipped(id, "isolated test chat not identified", fix)
    if (actual === undefined) return skipped(id, "not observed in isolated test chat", fix)
    const target = witness.testChat === "A"
    const ok = target && Equal.equals(actual, expected)
    if (!ok && target && Equal.equals(actual, prefix))
      return skipped(id, "incomplete test chat trace", fix)
    const detail = ok
      ? "matches isolated chat witness"
      : `expected ${JSON.stringify(expected)} on A, got ${JSON.stringify(actual)} on ${witness.testChat}`
    return { ...check(id, ok, detail, fix), source: witness.source }
  }
const chatEvidence = (witness: Witness | undefined, profile: BuildProfile): readonly Check[] => {
  const compare = compareChat(witness)
  return [
    compare(
      "anchor.message.actions",
      witness?.message,
      message,
      {
        ...message,
        actions: message.actions.slice(0, witness?.message?.actions.length),
      },
      `${profile.source} (message.actions) and src/slots.ts`,
    ),
    compare(
      "behavior.session.agent",
      witness?.agent,
      agent,
      {
        ...agent,
        views: agent.views.slice(0, witness?.agent?.views.length),
        nativeVisible: agent.nativeVisible.slice(0, witness?.agent?.nativeVisible.length),
      },
      `${profile.source} (sessionSurfaces.agent) and src/sessions/surfaces.tsx`,
    ),
    compare(
      "behavior.chat.routing",
      witness?.turns,
      turns,
      turns.slice(0, witness?.turns?.length),
      "src/conversation.ts and src/origin.ts",
    ),
  ]
}

/** The candidate cannot supply or update the expected trace. */
export const witnessChecks = (
  witness: Witness | undefined,
  profile: BuildProfile,
): readonly Check[] => {
  const fix = `${profile.source} (sidebar.projects-header) and src/slots.ts`
  const compare = (id: string, expected: unknown, actual: unknown): Check => {
    if (witness?.header === undefined) return skipped(id, "isolated header not observed", fix)
    const ok = Equal.equals(expected, actual)
    const detail = ok
      ? "matches witness v1"
      : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    return { ...check(id, ok, detail, fix), source: witness.source }
  }
  const header = witness?.header
  return [
    compare(
      "behavior.sidebar.placement",
      [mounted, mounted, absent, mounted],
      [header?.mounted, header?.rendered, header?.absent, header?.restored],
    ),
    compare("behavior.sidebar.click", [0, 1, 2, 2], header?.actions),
    compare("behavior.sidebar.cleanup", [absent, true], [header?.unloaded, header?.nativeRestored]),
    ...chatEvidence(witness, profile),
  ]
}

const waitFor = (ready: () => boolean) =>
  Effect.gen(function* () {
    for (let poll = 0; poll < 40 && !ready(); poll += 1) yield* Effect.sleep("100 millis")
  })

/** Exercise the real Mods entry. A pre-existing page cannot prove that the click worked. */
export const openMods = (doc: Document, profile: BuildProfile) =>
  Effect.gen(function* () {
    const button = () =>
      doc.querySelector<HTMLButtonElement>("[data-chatgpt-mod-settings-nav] button")
    const content = "[data-chatgpt-mod-settings-content]"
    const opened = () =>
      button()?.getAttribute("aria-current") === "page" &&
      doc.querySelectorAll(content).length === 1 &&
      doc.querySelector(profile.settingsPage.panel)?.querySelectorAll(content).length === 1
    yield* waitFor(() => button() !== null)
    const target = button()
    const closed = doc.querySelector(content) === null
    if (closed && target !== null) {
      target.click()
      yield* waitFor(opened)
    }
    const activated = closed && target !== null && opened()
    return check(
      "behavior.settings.open",
      activated,
      activated ? "Mods selected, one content area in settings" : "no transition to the Mods page",
      "src/mods-settings/mount.ts",
    )
  })
