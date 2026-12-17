import { Schema } from "effect"
import { useEffect, useState } from "react"

import { listKeys, post } from "./local.ts"

const read = Schema.decodeUnknownSync(
  Schema.Struct({
    sessions: Schema.Natural,
    database: Schema.Natural,
    png: Schema.Natural,
    unused: Schema.Natural,
    exports: Schema.Natural,
    count: Schema.Natural,
    report: Schema.Natural,
    stamp: Schema.String,
    files: Schema.String,
  }),
)
type Usage = ReturnType<typeof read>
const format = (v: number) =>
  v >= 1048576 ? (v / 1048576).toFixed(2) + " Mio" : (v / 1024).toFixed(1) + " Kio"
const clearBrowser = () => {
  for (const key of listKeys()) localStorage.removeItem(key)
}
const actions = {
  browser: "Effacer les préférences et brouillons locaux",
  images: "Nettoyer les images inutilisées",
  exports: "Supprimer les ZIP générés",
  purge: "Effacer toutes les revues",
}
const clean = async (kind: keyof typeof actions, data: Usage) => {
  const message =
    kind === "purge"
      ? "Toutes les sessions de tous les projets, historiques et brouillons locaux seront supprimés. Les captures actuelles et les ZIP restent disponibles."
      : "Cette opération est définitive."
  if (
    !confirm(
      actions[kind] +
        " ?\n" +
        String(data.sessions) +
        " revues · " +
        String(data.count) +
        " ZIP. " +
        message,
    )
  )
    return
  if (kind !== "browser") {
    const res = await post("/clean", JSON.stringify({ kind, stamp: data.stamp, files: data.files }))
    if (!res.ok)
      throw new Error("Les données ont changé ou le nettoyage a échoué. Actualise les compteurs.")
  }
  if (kind === "browser" || kind === "purge") {
    clearBrowser()
    location.assign("/")
  } else location.reload()
}
const Sizes = ({ data }: { data: Usage }) => {
  const browser = listKeys().reduce(
    (n, k) => n + 2 * (k.length + (localStorage.getItem(k)?.length ?? 0)),
    0,
  )
  return (
    <dl className="sizes">
      <dt>
        Base locale · {data.sessions} revue{data.sessions > 1 ? "s" : ""}
      </dt>
      <dd>{format(data.database)}</dd>
      <dt>Dont images · {data.unused} inutilisées</dt>
      <dd>{format(data.png)}</dd>
      <dt>Rapport de captures</dt>
      <dd>{format(data.report)}</dd>
      <dt>Exports · {data.count} ZIP</dt>
      <dd>{format(data.exports)}</dd>
      <dt>Navigateur · estimation</dt>
      <dd>{format(browser)}</dd>
    </dl>
  )
}
export const UsagePanel = () => {
  const [data, set] = useState<Usage>()
  const [error, fail] = useState("")
  const [busy, wait] = useState(false)
  useEffect(() => {
    void fetch("/usage")
      .then(async (r) => read(await r.json()))
      .then(set)
      .catch((e) => {
        fail(String(e))
      })
  }, [])
  if (!data) return <p>{error || "Calcul de l’espace utilisé…"}</p>
  return (
    <>
      <Sizes data={data} />
      <a href="/backup" download="atelier.sqlite">
        Télécharger une sauvegarde SQLite
      </a>
      <p>
        Tous les projets de cet atelier. La sauvegarde inclut les images et les historiques. Les
        exports et le rapport restent séparés.
      </p>
      <fieldset disabled={busy}>
        {(["browser", "images", "exports", "purge"] as const).map((kind) => (
          <button
            key={kind}
            className={kind === "purge" ? "danger" : ""}
            onClick={() => {
              wait(true)
              void clean(kind, data)
                .catch((e) => {
                  fail(String(e))
                })
                .finally(() => {
                  wait(false)
                })
            }}
          >
            {actions[kind]}
          </button>
        ))}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
