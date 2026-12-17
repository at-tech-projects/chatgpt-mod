import { Schema } from "effect"

import type { Zone } from "../model.ts"

const rect = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
})
const read = Schema.decodeUnknownOption(Schema.fromJsonString(rect))
const clamp = (v: number) => Math.max(0, Math.min(1, v))

export const bounds = (raw: string, width: number, height: number): Zone | null => {
  const parsed = read(raw)
  if (parsed._tag === "None" || width <= 0 || height <= 0) return null
  const r = parsed.value
  const x = clamp(r.x / width)
  const y = clamp(r.y / height)
  const w = clamp((r.x + r.width) / width) - x
  const h = clamp((r.y + r.height) / height) - y
  return w > 0 && h > 0 ? { x, y, w, h } : null
}
