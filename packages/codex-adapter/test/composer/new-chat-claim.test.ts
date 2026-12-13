import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"

import type { NewChatSubmission } from "@chatgpt-mod/sdk"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { Effect, Exit, Scope } from "effect"

import { makeNewChatClaim } from "../../src/composer/new-chat-claim.ts"
import type { DomWatcher } from "../../src/page/dom.ts"
import { newChat26_1209, newChatSetup } from "../../src/profiles/26-1209/new-chat.ts"
import { attach, Emitter, fiber, FOLDER, newChatScreen } from "../fixtures/new-chat-screen.ts"

beforeAll(() => {
  GlobalRegistrator.register()
})
afterEach(() => {
  document.body.replaceChildren()
})
afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const fakeWatcher = () => {
  const listeners = new Set<() => void>()
  const watcher: DomWatcher = {
    subscribe: (listener) =>
      Effect.acquireRelease(
        Effect.sync(() => listeners.add(listener)),
        () => Effect.sync(() => listeners.delete(listener)),
      ).pipe(Effect.asVoid),
  }
  const changed = () => {
    for (const listener of listeners) listener()
  }
  return { watcher, changed }
}

const editing = {
  read: (editor: HTMLElement) => editor.textContent,
  write: (_: Document, editor: HTMLElement, value: string) => {
    editor.textContent = value
  },
}

test("the profile reads the new-chat screen and places the setup anchor after the project", () => {
  const screen = newChatScreen()
  const root = newChat26_1209.root(document)
  if (root === null) throw new Error("Missing new-chat screen")
  expect(newChat26_1209.target(root)).toEqual({ cwd: FOLDER, model: "gpt-test" })
  expect(newChat26_1209.submitEmitter(root)).toBe(screen.emitter)
  expect(newChat26_1209.isSendButton(screen.send, root)).toBe(true)
  for (const other of root.querySelectorAll("[data-composer-trailing-controls] button:not(#send)"))
    expect(newChat26_1209.isSendButton(other, root)).toBe(false)
  const [target] = newChatSetup(document)
  expect(target?.parent).toBe(screen.row)
  expect(target?.before).toBe(screen.row.querySelector("#more"))
  expect(target?.props).toEqual({ cwd: FOLDER })
  root.hidden = true
  expect(newChatSetup(document)).toEqual([])
})

const local = (root: string) => ({
  worktreeEnvironmentWorkspaceRoot: root,
  worktreeEnvironmentHostId: "local",
})

test("a project on another host or outside an absolute local folder gives no folder to the switch", () => {
  newChatScreen()
  const picker = document.querySelector('[data-composer-navigation-target="workspace-project"]')
  for (const props of [
    { worktreeEnvironmentWorkspaceRoot: FOLDER, worktreeEnvironmentHostId: "remote" },
    local("project"),
    local("//server/share/project"),
    local("\\\\server\\share\\project"),
  ]) {
    attach(picker, fiber({}, fiber(props)))
    const root = newChat26_1209.root(document)
    if (root === null) throw new Error("Missing new-chat screen")
    expect(newChat26_1209.target(root).cwd).toBeNull()
  }
})

test("a local macOS project gives its folder to the switch, the window's guard checks the platform", () => {
  newChatScreen()
  const picker = document.querySelector('[data-composer-navigation-target="workspace-project"]')
  attach(
    picker,
    fiber(
      {},
      fiber({
        worktreeEnvironmentWorkspaceRoot: "/Users/arthur/project",
        worktreeEnvironmentHostId: "local",
      }),
    ),
  )
  const root = newChat26_1209.root(document)
  if (root === null) throw new Error("Missing new-chat screen")
  expect(newChat26_1209.target(root).cwd).toBe("/Users/arthur/project")
})

test("the claim follows a re-rendered composer and restores every emitter it wrapped", async () => {
  const screen = newChatScreen()
  const { watcher, changed } = fakeWatcher()
  const sent: string[] = []
  const claim = makeNewChatClaim(document, newChat26_1209, watcher, editing)
  const scope = Scope.makeUnsafe()
  const handler = ({ text }: NewChatSubmission) =>
    Effect.sync(() => {
      sent.push(text)
      return true
    })
  expect(Effect.runSync(Scope.provide(claim(handler), scope))._tag).toBe("Supported")
  const next = new Emitter()
  attach(
    document.querySelector("#editor-host"),
    fiber({ composerController: { eventEmitter: next } }),
  )
  changed()
  expect(next.emit("submit")).toBe(true)
  await Bun.sleep(10)
  expect(sent).toEqual(["Retrouver mon brouillon"])
  expect(screen.editor.textContent).toBe("")
  Effect.runSync(Scope.close(scope, Exit.void))
  expect([Object.hasOwn(screen.emitter, "emit"), Object.hasOwn(next, "emit")]).toEqual([
    false,
    false,
  ])
  expect(screen.emitter.emit("submit")).toBe(true)
  expect(screen.native.submits).toBe(1)
})

test("a second send while the first is pending and a failing holder both keep the draft", async () => {
  const screen = newChatScreen()
  const { watcher } = fakeWatcher()
  let calls = 0
  const claim = makeNewChatClaim(document, newChat26_1209, watcher, editing)
  const scope = Scope.makeUnsafe()
  Effect.runSync(
    Scope.provide(
      claim(() =>
        Effect.suspend(() => {
          calls++
          return Effect.sleep("5 millis").pipe(Effect.andThen(Effect.die("broken")))
        }),
      ),
      scope,
    ),
  )
  screen.emitter.emit("submit")
  screen.send.click()
  await Bun.sleep(30)
  expect(calls).toBe(1)
  expect(screen.editor.textContent).toBe("Retrouver mon brouillon")
  expect(screen.native).toEqual({ submits: 0, clicks: 0 })
  Effect.runSync(Scope.close(scope, Exit.void))
})
