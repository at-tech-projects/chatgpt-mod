import { strict as assert } from "node:assert"
import { mkdtemp, readdir, rmdir, unlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { TrackerReply, type TrackerRequest } from "@chatgpt-mod/protocol"
import { Effect, Schema } from "effect"

import { handleTracker } from "../../src/main/trackers/tracker.ts"

const clean = async (folder: string): Promise<void> => {
  const entries = await readdir(folder, { withFileTypes: true })
  await Promise.all(
    entries.map((entry) => {
      const file = join(folder, entry.name)
      return entry.isDirectory() ? clean(file) : unlink(file)
    }),
  )
  await rmdir(folder)
}

export const temporaryTracker = async () => {
  const root = await mkdtemp(join(tmpdir(), "chatgpt-mod-tracker-"))
  const config = join(root, "config.json")
  const folder = config + ".trackers"
  return {
    root,
    config,
    folder,
    async files() {
      const names = await readdir(folder, { recursive: true })
      return names
        .filter((name) => /\.(?:md|sqlite|json)$/u.test(name))
        .map((name) => join(folder, name))
    },
    send: async (request: TrackerRequest, handle = handleTracker) => {
      const reply = await Effect.runPromise(handle(config, request))
      assert.ok(Schema.is(TrackerReply)(reply))
      return reply
    },
    [Symbol.asyncDispose]: () => clean(root),
  }
}

export const saved = (reply: TrackerReply) => {
  assert.equal(reply._tag, "Saved", JSON.stringify(reply))
  return reply.ticket
}

export const page = (reply: TrackerReply) => {
  assert.equal(reply._tag, "Page", JSON.stringify(reply))
  return reply
}

export const content = { title: "L'été 🧭", body: "## Détails\r\n\n---\n\n# 🎶\n" }
export const target = { plugin: "notes", projectId: "../../C:\\work\\other" }
export const create = { _tag: "Create", ...target, ...content, requestId: "../CON:1" } as const
export const list = { _tag: "List", ...target, cursor: null } as const
