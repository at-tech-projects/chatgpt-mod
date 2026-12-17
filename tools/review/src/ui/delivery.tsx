import { Schema } from "effect"
import { Archive, Clipboard, Download, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { pack } from "../export/pack.ts"
import { prompt, type Item } from "../export/prompt.ts"
import { post } from "./local.ts"

type Bundle = { zip: Blob; path: string }
const create = async (items: Item[]) => {
  const zip = await pack(items)
  const response = await post("/export", zip, "application/zip")
  if (!response.ok) throw new Error("Échec de l’écriture de l’archive")
  const { path } = Schema.decodeUnknownSync(Schema.Struct({ path: Schema.String }))(
    await response.json(),
  )
  return { path, zip }
}
export const Delivery = ({ items, close }: { items: Item[]; close: () => void }) => {
  const [bundle, ready] = useState<Bundle>()
  const [error, fail] = useState("")

  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const { busy, generate } = useExport(items, ready, fail)
  return (
    <dialog ref={dialog} onCancel={close}>
      <div className="row">
        <h2>Dossier pour l’agent</h2>
        <button title="Fermer" onClick={close}>
          <X />
        </button>
      </div>
      <Counts items={items} />
      <p>
        Le ZIP contient le prompt, les données structurées, les originaux, les images numérotées et
        les détails de chaque zone. Aucun envoi automatique.
      </p>
      {bundle ? (
        <Result bundle={bundle} fail={fail} />
      ) : (
        <>
          <textarea aria-label="Prompt complet" readOnly value={prompt(items)} rows={11} />
          <button className="primary" onClick={generate} disabled={busy}>
            <Archive />
            {busy ? "Création…" : "Créer le ZIP"}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  )
}

function useDownload(zip: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const download = URL.createObjectURL(zip)
    setUrl(download)
    return () => {
      URL.revokeObjectURL(download)
    }
  }, [zip])
  return url
}

function Result({ bundle, fail }: { bundle: Bundle; fail: (msg: string) => void }) {
  const url = useDownload(bundle.zip)
  const [copied, mark] = useState(false)
  const message =
    "Ouvre l’archive locale " +
    bundle.path +
    " dans un dossier de travail, lis PROMPT.md puis traite les retours avec les captures et manifest.json."
  const copy = () => {
    void navigator.clipboard
      .writeText(message)
      .then(() => {
        mark(true)
        return true
      })
      .catch(() => {
        fail("Copie manuelle dans le champ ci-dessus.")
      })
  }

  return (
    <>
      <label>
        Instruction pour un agent sur cet ordinateur
        <textarea
          readOnly
          rows={6}
          value={message}
          onFocus={(e) => {
            e.target.select()
          }}
        />
      </label>
      <p>Pour un agent distant, joins le ZIP et demande-lui de lire PROMPT.md.</p>
      <div className="row">
        <a href={url} download="revue.zip">
          <Download />
          Télécharger le ZIP
        </a>
        <button className="primary" onClick={copy}>
          <Clipboard />
          {copied ? "Copié" : "Copier l’instruction"}
        </button>
      </div>
    </>
  )
}

function useExport(items: Item[], ready: (v: Bundle) => void, fail: (s: string) => void) {
  const [busy, wait] = useState(false)
  const generate = () => {
    wait(true)
    void create(items)
      .then(ready)
      .catch((e) => {
        fail(String(e))
      })
      .finally(() => {
        wait(false)
      })
  }
  return { busy, generate }
}

const Counts = ({ items }: { items: Item[] }) => {
  const notes = items.reduce((sum, item) => sum + item.review.notes.length, 0)
  return (
    <p>
      {items.length} rendu{items.length > 1 ? "s" : ""} · {notes} commentaire{notes > 1 ? "s" : ""}{" "}
      · Tous les thèmes annotés
    </p>
  )
}
