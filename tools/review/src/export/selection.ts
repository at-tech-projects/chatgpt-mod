import type { Session } from "../core/contracts.ts"
import type { Review, Shot } from "../model.ts"
interface Source {
  shots: Shot[]
  read: (shot: Shot) => Review
  snapshot: () => { session: Session }
}

export const reviewed = (j: Source, plugin: string) =>
  j.shots
    .filter((s) => {
      const r = j.read(s)
      return (
        r.excluded !== true &&
        s.plugin === plugin &&
        (r.decision !== "pending" || r.notes.length > 0)
      )
    })
    .map((shot) => {
      const review = j.read(shot)
      const alternate = review.notes.some((n) => n.both)
        ? j.shots.find(
            (t) => t.isolated === shot.isolated && t.group === shot.group && t.theme !== shot.theme,
          )
        : undefined
      const companion = j.shots.find(
        (t) => t.isolated !== shot.isolated && t.group === shot.group && t.theme === shot.theme,
      )
      return { session: j.snapshot().session, shot, review, alternate, companion }
    })
