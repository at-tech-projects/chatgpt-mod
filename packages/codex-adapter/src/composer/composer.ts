import { type Composer, type PromptTransform, type Support, writable } from "@chatgpt-mod/sdk"
import { Effect, Scope } from "effect"

import type { DomWatcher } from "../page/dom.ts"
import type { BuildProfile, PromptCall } from "../profiles.ts"
import type { RpcCalls } from "../traffic/rpc-port.ts"
import { makeNewChatClaim } from "./new-chat-claim.ts"

/** Plain text of the editor: one line per paragraph. */
const readDraft = (editor: HTMLElement) =>
  editor.children.length === 0
    ? editor.textContent
    : [...editor.children].map((block) => block.textContent).join("\n")

/** Puts the selection on the whole editor (replace) or at its end (insert, when unfocused). */
const select = (doc: Document, editor: HTMLElement, mode: "replace" | "insert") => {
  editor.focus()
  const selection = doc.getSelection()
  if (selection === null) return
  if (mode === "insert" && editor.contains(selection.anchorNode)) return
  const range = doc.createRange()
  range.selectNodeContents(editor)
  if (mode === "insert") range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

/** Edits the DOM directly when the page has no editing command (the editor re-reads it). */
const editDom = (doc: Document, editor: HTMLElement, text: string, mode: "replace" | "insert") => {
  if (mode === "insert") {
    const last = editor.lastElementChild ?? editor
    last.append(doc.createTextNode(text))
  } else {
    editor.replaceChildren(
      ...text.split("\n").map((line) => {
        const paragraph = doc.createElement("p")
        paragraph.textContent = line
        return paragraph
      }),
    )
  }
  editor.dispatchEvent(
    new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }),
  )
}

/**
 * Types like the user does: the rich editor (ProseMirror on 26.1201) keeps its own state in sync
 * with the native editing command. The command is deprecated but it is the only input path the
 * page's editor and its undo history both understand.
 */
const typeText = (doc: Document, text: string) => {
  const operation = text === "" ? "delete" : "insertText"
  // oxlint-disable-next-line typescript/no-deprecated
  return typeof doc.execCommand === "function" && doc.execCommand(operation, false, text)
}

/** Writes into one editor as the user would, falling back to a DOM edit the editor re-reads. */
const write = (doc: Document, editor: HTMLElement, text: string, mode: "replace" | "insert") => {
  if (text === "" && mode === "insert") return
  select(doc, editor, mode)
  if (!typeText(doc, text)) editDom(doc, editor, text, mode)
}

/** Applies transforms one after the other; a failing one is skipped and logged. */
const runTransforms = (
  transforms: ReadonlyArray<PromptTransform>,
  text: string,
  chatId: string | null,
) =>
  Effect.runPromise(
    Effect.reduce(
      transforms,
      () => text,
      (current: string, transform) =>
        Effect.suspend(() => {
          const result = transform({ text: current, chatId })
          return typeof result === "string" ? Effect.succeed(result) : result
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("[chatgpt-mod] prompt transform failed", cause).pipe(
              Effect.as(current),
            ),
          ),
        ),
    ),
  )

const makeDraft = (doc: Document, profile: BuildProfile, watcher: DomWatcher) => {
  const editor = () => doc.querySelector<HTMLElement>(profile.composer.editor)
  return Effect.gen(function* () {
    const draft = writable("")
    const refresh = () => {
      const element = editor()
      draft.set(element === null ? "" : readDraft(element))
    }
    yield* watcher.subscribe(refresh)
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        doc.addEventListener("input", refresh, true)
      }),
      () =>
        Effect.sync(() => {
          doc.removeEventListener("input", refresh, true)
        }),
    )
    refresh()
    const edit = (text: string, mode: "replace" | "insert") =>
      Effect.sync(() => {
        const element = editor()
        if (element === null) return false
        write(doc, element, text, mode)
        refresh()
        return true
      })
    return { draft, edit }
  })
}

/** Prompt transforms, applied to the RPC calls that carry a prompt (profile.rpc.prompts). */
const makeTransforms = (profile: BuildProfile, rpc: RpcCalls) =>
  Effect.gen(function* () {
    const transforms: Array<PromptTransform> = []
    const scope = yield* Effect.scope
    let installed = false
    const rewrite = (call: PromptCall) => async (args: ReadonlyArray<unknown>) => {
      const prompt = call.read(args)
      if (prompt === undefined || transforms.length === 0) return args
      const text = await runTransforms([...transforms], prompt.text, prompt.chatId)
      return text === prompt.text ? args : call.write(args, text)
    }
    const install = Effect.gen(function* () {
      if (installed) return
      installed = true
      for (const call of profile.rpc.prompts) {
        yield* rpc.intercept(call.method, rewrite(call)).pipe(Scope.provide(scope))
      }
    })
    return (transform: PromptTransform): Effect.Effect<Support, never, Scope.Scope> =>
      profile.rpc.prompts.length === 0
        ? Effect.succeed({
            _tag: "Unsupported",
            reason: `no prompt call known on Codex ${profile.name}`,
          })
        : install.pipe(
            Effect.andThen(
              Effect.acquireRelease(
                Effect.sync(() => {
                  transforms.push(transform)
                }),
                () =>
                  Effect.sync(() => {
                    transforms.splice(transforms.indexOf(transform), 1)
                  }),
              ),
            ),
            Effect.as({ _tag: "Supported" } as const),
          )
  })

/**
 * Composer of the Codex window: the draft is read from the editor and written with the page's
 * editing commands; prompt transforms rewrite the text of the RPC calls that carry a prompt to
 * the main process, before they leave the page. Only an exact build lets a plugin hold the send
 * of the new-chat screen.
 */
export const makeComposer = (
  doc: Document,
  profile: BuildProfile,
  rpc: RpcCalls,
  watcher: DomWatcher,
  exact: boolean,
) =>
  Effect.gen(function* () {
    const { draft, edit } = yield* makeDraft(doc, profile, watcher)
    const transformPrompts = yield* makeTransforms(profile, rpc)
    const screen = exact ? profile.newChat : undefined
    const claimNewChat =
      screen === undefined
        ? () =>
            Effect.succeed<Support>({
              _tag: "Unsupported",
              reason: `no known new-chat screen on Codex ${profile.name}`,
            })
        : makeNewChatClaim(doc, screen, watcher, { read: readDraft, write })
    return {
      draft,
      setDraft: (text) => edit(text, "replace"),
      insert: (text) => edit(text, "insert"),
      transformPrompts,
      claimNewChat,
    } satisfies Composer["Service"]
  })
