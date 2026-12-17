import { Schema } from "effect"

export const decisions = ["pending", "approved", "change", "remove", "discuss"] as const
export const labels = {
  pending: "À revoir",
  approved: "Validé",
  change: "Modifier",
  remove: "Retirer",
  discuss: "Discuter",
}
const unit = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
const Zone = Schema.Struct({ x: unit, y: unit, w: unit, h: unit })
export type Zone = typeof Zone.Type
export const priorities = ["Faible", "Normale", "Haute"] as const
const Comment = Schema.Struct({
  id: Schema.NonEmptyString,
  body: Schema.String,
  zone: Schema.NullOr(Zone),
  priority: Schema.Literals(priorities),
  both: Schema.Boolean,
})
export type Note = typeof Comment.Type
export const Review = Schema.Struct({
  excluded: Schema.optional(Schema.Boolean),
  decision: Schema.Literals(decisions),
  notes: Schema.Array(Comment),
})
export type Review = typeof Review.Type
const empty: Review = { decision: "pending", notes: [] }
const ShotSchema = Schema.Struct({
  id: Schema.String,
  group: Schema.String,
  plugin: Schema.String,
  folder: Schema.String,
  title: Schema.String,
  theme: Schema.String,
  file: Schema.String,
  source: Schema.String,
  target: Schema.String,
  isolated: Schema.Boolean,
  component: Schema.String,
  scene: Schema.String,
  appearance: Schema.String,
  paired: Schema.Boolean,
  bounds: Schema.NullOr(Zone),
  aria: Schema.String,
  hash: Schema.String,
  width: Schema.Natural,
  height: Schema.Natural,
  created: Schema.String,
  previous: Schema.NullOr(Schema.String),
})
export type Shot = typeof ShotSchema.Type
export const Entry = Schema.Struct({
  revision: Schema.Natural,
  time: Schema.String,
  hash: Schema.String,
  review: Review,
})
export type Entry = typeof Entry.Type
export const PageData = Schema.Struct({
  shots: Schema.mutable(Schema.Array(ShotSchema)),
  entries: Schema.Record(Schema.String, Entry),
})
export type PageData = typeof PageData.Type
export const Save = Schema.Struct({
  restore: Schema.optional(Schema.Literal(true)),
  id: Schema.NonEmptyString,
  hash: Schema.NonEmptyString,
  revision: Schema.Natural,
  review: Review,
})
export type Save = typeof Save.Type
export const box = (a: { x: number; y: number }, b: { x: number; y: number }): Zone => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})
export const pixels = (z: Zone, width: number, height: number) => ({
  x: Math.round(width * z.x),
  y: Math.round(height * z.y),
  width: Math.round(width * z.w),
  height: Math.round(height * z.h),
})
export const current = (entry: Entry | undefined, shot: Shot) =>
  entry?.hash === shot.hash ? entry.review : empty
