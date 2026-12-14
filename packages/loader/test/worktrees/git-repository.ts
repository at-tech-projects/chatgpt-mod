import { strict as assert } from "node:assert"
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import type { WorktreeReply, WorktreeRequest } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { git, type Git, runGit } from "../../src/main/worktrees/git.ts"
import { makeWorktreeHandler } from "../../src/main/worktrees/worktree.ts"
import { cleanup } from "./fixture.ts"

/** A disposable repository with one commit, a home for worktrees and the real Git handler. */
export const executable = Bun.which("git")
export const scope = { plugin: "demo", projectId: "project", chatId: "chat" } as const
const identity = ["-c", "user.name=Tester", "-c", "user.email=test@example.invalid"]
const run = (cwd: string, ...args: string[]) => Effect.runPromise(git(runGit, cwd, ...args))
export const ready = (reply: WorktreeReply) => {
  assert.equal(reply._tag, "Ready", JSON.stringify(reply))
  return reply
}

/** `wrap` can observe or fail the host's Git commands to inject faults. */
export const repository = async (
  wrap: (git: Git) => Git = (same) => same,
  // The person's line-ending settings change stored bytes. Tests opt in explicitly.
  lineEndings = false,
) => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "codex-worktree-bases-")))
  const home = join(temp, "home")
  const root = join(temp, "main repo")
  await mkdir(home)
  await mkdir(root)
  const commit = async (cwd: string, file: string, text: string) => {
    await writeFile(join(cwd, file), text)
    await run(cwd, "add", "--", file)
    await run(cwd, ...identity, "commit", "--quiet", "--no-gpg-sign", "-m", "Edit " + file)
    return (await run(cwd, "rev-parse", "HEAD")).trim()
  }
  await run(root, "init", "--quiet", "--template=", "--initial-branch=main")
  const first = await commit(root, "readme.txt", "start\n")
  const handler = makeWorktreeHandler(home, wrap(runGit), { lineEndings })
  const send = (request: WorktreeRequest) => Effect.runPromise(handler(root, request))
  const acquire = (key: string, bases?: string[]) =>
    send({ _tag: "Acquire", ...scope, agentId: "agent-" + key, key, ...(bases && { bases }) })
  // A ticket whose agent committed one file on its dedicated branch.
  const ticket = async (key: string, file: string, text: string, bases?: string[]) => {
    const tree = ready(await acquire(key, bases))
    const revision = await commit(tree.cwd, file, text)
    return { ...tree, revision }
  }
  const main = async () => ({
    head: (await run(root, "rev-parse", "HEAD")).trim(),
    status: await run(root, "status", "--porcelain=v1", "--untracked-files=all"),
    branches: (await run(root, "for-each-ref", "--format=%(refname)", "refs/heads/codex-mod/"))
      .trim()
      .split("\n")
      .filter(Boolean),
  })
  const integrate = (key: string, revision: string) =>
    send({ _tag: "Integrate", ...scope, key, revision })
  return {
    root,
    home,
    first,
    run,
    commit,
    acquire,
    ready,
    ticket,
    main,
    integrate,
    send,
    [Symbol.asyncDispose]: () => cleanup(temp),
  }
}
