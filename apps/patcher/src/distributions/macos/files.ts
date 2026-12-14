import { Effect, FileSystem, Option } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

import { checkDirectory } from "../../filesystem/paths.ts"
import { MacCopyError } from "./layout.ts"

const changed = (path: string) => new MacCopyError({ message: "Unsafe or changed path: " + path })

const directory = (path: string, device: bigint) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const info = yield* fs.lstat(path)
    if (info.type !== "Directory" || info.dev !== device || (yield* fs.realPath(path)) !== path)
      return yield* changed(path)
    return Option.getOrThrow(info.ino)
  })

/** Inventory before unlinking anything. Never descend into links or mounted volumes. */
export const macInventory = (root: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* checkDirectory(root)
    const device = (yield* fs.lstat(root)).dev
    const pending = [root]
    const folders: Array<{ path: string; ino: bigint; files: string[] }> = []
    let bytes = 0
    for (const path of pending) {
      const ino = yield* directory(path, device)
      const files: string[] = []
      for (const name of yield* fs.readDirectory(path)) {
        const file = path + "/" + name
        const info = yield* fs.lstat(file)
        if (info.dev !== device) return yield* changed(file)
        if (info.type === "Directory") pending.push(file)
        else if (info.type === "File" || info.type === "SymbolicLink") {
          files.push(file)
          bytes += Number(info.size)
        } else return yield* changed(file)
      }
      folders.push({ path, ino, files })
    }
    return { folders, device, bytes }
  })

/** Unlink only enumerated files. rmdir refuses a directory that gained any new entry. */
export const removeInventory = ({
  folders,
  device,
}: Effect.Success<ReturnType<typeof macInventory>>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    // Some runtimes extract read-only folders (r-x). Unlinking a file or removing a folder
    // needs a writable parent, so every inventoried folder, still the same one, becomes
    // writable by its owner before anything is removed.
    const writable = ({ path, ino }: (typeof folders)[number]) =>
      Effect.gen(function* () {
        if ((yield* directory(path, device)) !== ino) return yield* changed(path)
        const mode = (yield* fs.lstat(path)).mode
        if ((mode & 0o700) !== 0o700) yield* fs.chmod(path, (mode & 0o7777) | 0o700)
      })
    // Remove the root and its files (including ownership markers) last.
    const empty = ({ path, ino, files }: (typeof folders)[number]) =>
      Effect.gen(function* () {
        if ((yield* directory(path, device)) !== ino) return yield* changed(path)
        yield* Effect.forEach(files, (file) => fs.remove(file), { concurrency: 8, discard: true })
      })
    const removeEmpty = (paths: string[]) =>
      Effect.gen(function* () {
        const code = yield* spawner.exitCode(ChildProcess.make("/bin/rmdir", paths))
        if (Number(code) !== 0) return yield* changed(paths[0] ?? "")
      })
    const [root, ...nested] = folders
    if (!root) return
    yield* Effect.forEach(folders, writable, { discard: true })
    const ordered = nested.toReversed()
    for (let i = 0; i < ordered.length; i += 64) {
      const batch = ordered.slice(i, i + 64)
      for (const dir of batch) yield* empty(dir)
      yield* removeEmpty(batch.map((d) => d.path))
    }
    yield* empty(root)
    yield* removeEmpty([root.path])
  })
