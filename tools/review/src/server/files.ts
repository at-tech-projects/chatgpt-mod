import { Schema } from "effect"

import type { Shot } from "../model.ts"
import type { storage } from "./storage.ts"

const exportsIn = (dir: string) =>
  Array.from(
    new Bun.Glob("exports/revue-*.zip").scanSync({
      cwd: dir,
      onlyFiles: true,
      followSymlinks: false,
    }),
  )
    .filter((path) => /^exports[/\\]revue-[a-f0-9-]{36}\.zip$/u.test(path))
    .map((path) => Bun.file(dir + "/" + path))
const sum = (files: ReturnType<typeof exportsIn>) => files.reduce((n, f) => n + f.size, 0)
const key = (files: ReturnType<typeof exportsIn>) =>
  Bun.hash(
    JSON.stringify(files.map((f) => f.name).toSorted((a, b) => String(a).localeCompare(String(b)))),
  ).toString()
const input = Schema.decodeUnknownSync(
  Schema.Struct({
    kind: Schema.Literals(["purge", "exports", "images"]),
    stamp: Schema.String,
    files: Schema.String,
  }),
)
export const filesApi =
  (store: ReturnType<typeof storage>, shots: Shot[], dir: string) => async (request: Request) => {
    const path = new URL(request.url).pathname
    if (path === "/backup")
      return new Response(store.backup(), {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment; filename=atelier.sqlite",
          "Cache-Control": "no-store",
        },
      })
    const files = exportsIn(dir)
    if (path === "/usage") {
      const database = ["", "-wal", "-shm"].map((s) => Bun.file(dir + "/reviews.sqlite" + s))
      return Response.json({
        ...store.status(shots),
        database: sum(database),
        report: Bun.file(dir + "/tests.json").size,
        exports: sum(files),
        count: files.length,
        files: key(files),
      })
    }
    const op = await request
      .json()
      .then((data) => input(data))
      .catch(() => null)
    if (!op) return new Response(null, { status: 400 })
    if (op.kind === "exports") {
      if (key(files) !== op.files) return new Response(null, { status: 409 })
      await Promise.all(files.map((f) => f.unlink()))
    } else if (!store.clean(shots, op.stamp, op.kind === "purge"))
      return new Response(null, { status: 409 })
    return Response.json({ ok: true })
  }
