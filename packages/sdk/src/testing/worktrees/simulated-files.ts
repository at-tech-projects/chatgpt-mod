/** Files of a simulated copy or revision: path → content. */
export type Files = ReadonlyMap<string, string>

export const changedPaths = (from: Files, to: Files) =>
  [...new Set([...from.keys(), ...to.keys()])]
    .filter((path) => from.get(path) !== to.get(path))
    .toSorted()

const restrictedPart =
  /^(?:\.|node_modules$|dist$|build$|coverage$|vendor$|secrets?|credentials?|passwords?|tokens?(?:\.|$)|id_(?:rsa|ed25519|ecdsa|dsa))|\.(?:key|pem|pfx|p12|crt|kdbx|env|token|db|sqlite|log)$/iu

/** The host's naming rule for paths it commits for an agent. Other paths are never restored. */
export const restorable = (path: string) =>
  path.length <= 512 &&
  path
    .split("/")
    .every((part) => /^[a-zA-Z0-9_][a-zA-Z0-9_. -]*$/u.test(part) && !restrictedPart.test(part))

/** `base` with the given paths set to their version in `source`, or removed. */
export const withPaths = (base: Files, source: Files, paths: readonly string[]) => {
  const next = new Map(base)
  for (const path of paths) {
    const value = source.get(path)
    if (value === undefined) next.delete(path)
    else next.set(path, value)
  }
  return next
}

const lineCount = (text: string | undefined) =>
  text === undefined || text === "" ? 0 : text.replace(/\n$/u, "").split("\n").length

/** Simple line counts, enough for the simulated diff view. */
export const lineChanges = (before: string | undefined, after: string | undefined) => ({
  added: lineCount(after),
  removed: lineCount(before),
})

const signed = (text: string | undefined, sign: string) =>
  (text ?? "")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => sign + line)

export const patchOf = (from: Files, to: Files, paths: readonly string[]) =>
  paths
    .map((path) => {
      return [
        "--- a/" + path,
        "+++ b/" + path,
        ...signed(from.get(path), "-"),
        ...signed(to.get(path), "+"),
      ].join("\n")
    })
    .join("\n")

export const asRecord = (files: Files) =>
  Object.fromEntries([...files].toSorted(([a], [b]) => a.localeCompare(b)))
