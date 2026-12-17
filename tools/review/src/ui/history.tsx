import { Schema } from "effect"
import { RotateCcw } from "lucide-react"
import { useEffect, useState } from "react"

import { Entry, labels, type Review, type Shot } from "../model.ts"
import { selected } from "./local.ts"
type Props = { archived: boolean; shot: Shot; restore: (value: Review) => void }
export const HistoryList = ({ shot, restore, archived }: Props) => {
  const [list, set] = useState<Entry[]>([])
  const [error, fail] = useState(false)
  useEffect(() => {
    void fetch("/history/" + shot.id + "?session=" + selected())
      .then(async (r) => {
        if (!r.ok) throw new Error()
        return Schema.decodeUnknownSync(Schema.mutable(Schema.Array(Entry)))(await r.json())
      })
      .then(set)
      .catch(() => {
        fail(true)
      })
  }, [shot])
  return (
    <div className="comments">
      {error && <p>Historique indisponible.</p>}
      {!error && list.length === 0 && <p>Aucune révision.</p>}
      {list.map((row) => (
        <article key={row.revision}>
          <strong>
            {labels[row.review.decision]} · v{row.revision}
          </strong>
          <small>{new Date(row.time).toLocaleString("fr-FR")}</small>
          {row.hash !== shot.hash && (
            <a href={"/image/" + row.hash} target="_blank" rel="noreferrer">
              Ouvrir l’ancienne capture
            </a>
          )}
          {row.review.notes.map((n) => (
            <p key={n.id}>{n.body}</p>
          ))}
          <button
            disabled={archived}
            onClick={() => {
              restore(row.review)
            }}
          >
            <RotateCcw />
            Restaurer
          </button>
        </article>
      ))}
    </div>
  )
}
