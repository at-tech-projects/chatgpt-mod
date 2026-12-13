import { expect, test } from "bun:test"

import { writable, type Workspace } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

import { resolveThreadProject } from "../../src/projects/workspace.ts"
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
