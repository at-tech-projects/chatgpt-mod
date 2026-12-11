import { type CdpSession, evaluateOn } from "@chatgpt-mod/cdp"
import { Effect, Schema } from "effect"

/** A pixel differs when one channel moves by more than this (anti-aliasing noise is smaller). */
const CHANNEL_TOLERANCE = 24
/** A capture fails when more than this share of its pixels differ. */
const MAX_DIFF_RATIO = 0.001

/** Runs in the browser: decodes both PNGs, counts differing pixels, paints them red. */
const COMPARE = `async (expected, actual, tolerance) => {
  const load = (data) => new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = "data:image/png;base64," + data
  })
  const [a, b] = await Promise.all([load(expected), load(actual)])
  if (a.width !== b.width || a.height !== b.height) {
    return { width: b.width, height: b.height, sizeOf: [a.width, a.height], diff: -1, png: null }
  }
  const pixels = (image) => {
    const canvas = document.createElement("canvas")
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext("2d", { willReadFrequently: true })
    context.drawImage(image, 0, 0)
    return { canvas, context, data: context.getImageData(0, 0, image.width, image.height) }
  }
  const left = pixels(a)
  const right = pixels(b)
  let diff = 0
  const x = left.data.data
  const y = right.data.data
  for (let i = 0; i < x.length; i += 4) {
    const changed = Math.abs(x[i] - y[i]) > tolerance || Math.abs(x[i + 1] - y[i + 1]) > tolerance ||
      Math.abs(x[i + 2] - y[i + 2]) > tolerance || Math.abs(x[i + 3] - y[i + 3]) > tolerance
    if (changed) { diff += 1; y[i] = 255; y[i + 1] = 0; y[i + 2] = 0; y[i + 3] = 255 }
    else { y[i + 3] = 40 }
  }
  right.context.putImageData(right.data, 0, 0)
  const png = diff === 0 ? null : right.canvas.toDataURL("image/png").slice(22)
  return { width: b.width, height: b.height, sizeOf: [a.width, a.height], diff, png }
}`

const Comparison = Schema.Struct({
  width: Schema.Int,
  height: Schema.Int,
  sizeOf: Schema.Array(Schema.Int),
  diff: Schema.Int,
  png: Schema.NullOr(Schema.String),
})

const base64 = (bytes: Uint8Array) => {
  const chunks: Array<string> = []
  for (let start = 0; start < bytes.length; start += 0x8000) {
    chunks.push(String.fromCodePoint(...bytes.subarray(start, start + 0x8000)))
  }
  return btoa(chunks.join(""))
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.codePointAt(0) ?? 0)

/** Compares two PNGs in the browser; `diff` = -1 when their sizes differ. */
export const comparePngs = (session: CdpSession, expected: Uint8Array, actual: Uint8Array) =>
  Effect.gen(function* () {
    const args = [base64(expected), base64(actual), CHANNEL_TOLERANCE].map((arg) =>
      JSON.stringify(arg),
    )
    const raw = yield* evaluateOn(session, `(${COMPARE})(${args.join(", ")})`)
    const result = yield* Schema.decodeUnknownEffect(Comparison)(raw)
    const ratio = result.diff < 0 ? 1 : result.diff / (result.width * result.height)
    return {
      ...result,
      ratio,
      ok: result.diff >= 0 && ratio <= MAX_DIFF_RATIO,
      diffPng: result.png === null ? null : fromBase64(result.png),
    }
  })
