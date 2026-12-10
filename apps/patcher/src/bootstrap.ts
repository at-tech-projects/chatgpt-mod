import { LOADER_ENV } from "@chatgpt-mod/protocol"

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const DIRECTIVE = /^\s*(["'])use strict\1;?/u

/**
 * One-line stub prepended to the app's main script. It requires the loader from disk (so the
 * loader can be updated without repatching) and never lets a loader failure stop the app.
 */
export const renderBootstrap = (loaderFile: string) =>
  [
    ";/* chatgpt-mod bootstrap */(() => { try {",
    ` const file = process.env[${JSON.stringify(LOADER_ENV)}] || ${JSON.stringify(loaderFile)};`,
    " require(file).start({ loaderFile: file });",
    ' } catch (error) { console.error("[chatgpt-mod] loader failed", error) } })();\n',
  ].join("")

/** Inserts `stub` at the top of `source`, after a leading "use strict" directive if any. */
export const withBootstrap = (source: Uint8Array, stub: string) => {
  const directive = DIRECTIVE.exec(decoder.decode(source.subarray(0, 64)))
  const at = directive === null ? 0 : encoder.encode(directive[0]).length
  const stubBytes = encoder.encode(stub)
  const out = new Uint8Array(source.length + stubBytes.length)
  out.set(source.subarray(0, at))
  out.set(stubBytes, at)
  out.set(source.subarray(at), at + stubBytes.length)
  return out
}
