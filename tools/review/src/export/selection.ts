import type { Session } from "../core/contracts.ts"
import type { Review, Shot } from "../model.ts"
interface Source {
  shots: Shot[]
  read: (shot: Shot) => Review
  snapshot: () => { session: Session }
}

const included = (review: Review) =>
  review.excluded !== true && (review.decision !== "pending" || review.notes.length > 0)

export const reviewCount = (j: Source, plugin: string) =>
  j.shots.reduce((count, s) => (s.plugin === plugin && included(j.read(s)) ? count + 1 : count), 0)

type Themes = Map<string, Shot>
function indexShots(shots: Shot[], plugin: string) {
  const groups = new Map<string, { context: Themes; isolated: Themes }>()
  for (const shot of shots) {
    if (shot.plugin !== plugin) continue
    let group = groups.get(shot.group)
    if (!group) {
      group = { context: new Map(), isolated: new Map() }
      groups.set(shot.group, group)
    }
    const themes = shot.isolated ? group.isolated : group.context
    if (!themes.has(shot.theme)) themes.set(shot.theme, shot)
  }
  return groups
}

export const reviewed = (j: Source, plugin: string) => {
  const groups = indexShots(j.shots, plugin)
  const { session } = j.snapshot()
  return j.shots.flatMap((shot) => {
    if (shot.plugin !== plugin) return []
    const review = j.read(shot)
    const group = groups.get(shot.group)
    if (!group || !included(review)) return []
    const themes = shot.isolated ? group.isolated : group.context
    const other = shot.isolated ? group.context : group.isolated
    const alternate = review.notes.some((n) => n.both) ? otherTheme(themes, shot.theme) : undefined
    return [{ session, shot, review, alternate, companion: other.get(shot.theme) }]
  })
}

// At most two entries: each key represents a distinct theme.
function otherTheme(themes: Themes, current: string) {
  const [first, second] = themes.values()
  return first?.theme === current ? second : first
}
