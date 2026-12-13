import { expect, test } from "bun:test"

import { type Chat, type Loadable, writable, type Workspace } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { resolveThreadProject, workspaceSettled } from "../../src/projects/workspace.ts"
import { thread } from "./threads.ts"

const project = { id: "stable", name: "Atlas", roots: ["c:\\Sample"] }
const listed = { ...thread, title: "A", projectId: project.id, running: false }
const workspace: Workspace["Service"] = {
  projects: writable({ status: "ready", value: [project] }),
  chats: writable({ status: "ready", value: [listed] }),
  refresh: Effect.void,
}

test("a server thread and its workspace entry share a project without overriding server identity", () => {
  expect(resolveThreadProject(thread, workspace).projectId).toBe("stable")
  expect(resolveThreadProject({ ...thread, id: "unlisted" }, workspace).projectId).toBe("stable")
  expect(resolveThreadProject({ ...thread, projectId: "actual" }, workspace).projectId).toBe(
    "actual",
  )
  expect(
    resolveThreadProject({ ...thread, cwd: "C:/sample-old" }, workspace).projectId,
  ).toBeUndefined()
  expect(
    resolveThreadProject(
      { ...thread, id: "unlisted" },
      {
        ...workspace,
        projects: writable({ status: "ready", value: [project, { ...project, id: "other" }] }),
      },
    ).projectId,
  ).toBeUndefined()
})

test("a thread waits for the first workspace load, at most the given delay, before resolving", async () => {
  const chats = writable<Loadable<ReadonlyArray<Chat>>>({ status: "loading" })
  const loading = { ...workspace, chats }
  const started = Date.now()
  await Effect.runPromise(workspaceSettled(loading, "50 millis"))
  expect(Date.now() - started).toBeGreaterThanOrEqual(40)
  const pending = Effect.runPromise(workspaceSettled(loading, "5 seconds"))
  chats.set({ status: "ready", value: [listed] })
  await pending
  expect(resolveThreadProject({ ...thread, id: "unlisted" }, loading).projectId).toBe("stable")
  chats.set({ status: "unsupported", reason: "no list" })
  const immediate = Date.now()
  await Effect.runPromise(workspaceSettled(loading, "5 seconds"))
  expect(Date.now() - immediate).toBeLessThan(1000)
})
