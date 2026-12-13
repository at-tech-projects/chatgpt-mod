import { Button, MarkdownEditor } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useRef, useState } from "react"

import type { Links } from "../../project/catalog.ts"
import { ErrorMessage, line, secondary, stack } from "../presentation.tsx"
import { Files } from "../project/files.tsx"

const maxBytes = 750000
const encodeFile = (file: File) =>
  Effect.tryPromise({
    try: () => file.arrayBuffer(),
    catch: () => "Lecture de la pièce jointe impossible.",
  }).pipe(
    Effect.map((buffer) => {
      const mime = /^image\/(?:png|jpeg|gif|webp)$/u.test(file.type)
        ? file.type
        : "application/octet-stream"
      const bytes = new Uint8Array(buffer)
      let raw = ""
      for (let start = 0; start < bytes.length; start += 8192)
        raw += String.fromCodePoint(...bytes.subarray(start, start + 8192))
      return { name: file.name || "Capture", data: "data:" + mime + ";base64," + btoa(raw) }
    }),
  )

interface Props {
  text: string
  change: (text: string) => void
  disabled: boolean
  links: Links
  attach: (links: Links) => void
  pending: (v: boolean) => void
}

const attachFiles =
  ({ links, attach, pending }: Props, report: (error: string) => void) =>
  (list: FileList) => {
    const files = Array.from(list)
    if (files.length === 0) return
    const size =
      files.reduce((n, f) => n + f.size, 0) +
      links.files.reduce((n, f) => n + f.data.length * 0.75, 0)
    if (size > maxBytes || files.some((file) => file.size === 0)) {
      report("Fichiers vides ou limite de 750 Ko par ticket dépassée.")
      return
    }
    report("")
    pending(true)
    Effect.runFork(
      Effect.forEach(files, encodeFile).pipe(
        Effect.match({
          onSuccess: (added) => {
            attach({ ...links, files: [...links.files, ...added] })
          },
          onFailure: report,
        }),
        Effect.ensuring(
          Effect.sync(() => {
            pending(false)
          }),
        ),
      ),
    )
  }

export const MarkdownComposer = (props: Props) => {
  const { links, attach, disabled, text, change } = props
  const file = useRef<HTMLInputElement>(null)
  const [error, report] = useState("")
  const add = attachFiles(props, report)
  return (
    <div style={{ ...stack, gap: 6 }}>
      <MarkdownEditor
        label="Description"
        value={text}
        onChange={change}
        disabled={disabled}
        placeholder="Décrivez le résultat attendu ou collez une capture…"
        onFiles={add}
      />
      <div style={line}>
        <input
          type="file"
          hidden
          ref={file}
          multiple
          onChange={(e) => {
            if (e.currentTarget.files) add(e.currentTarget.files)
            e.currentTarget.value = ""
          }}
        />
        <Button
          size="sm"
          icon="upload"
          variant="ghost"
          disabled={disabled}
          onClick={() => {
            file.current?.click()
          }}
        >
          Joindre un fichier
        </Button>
        <span style={secondary}>Sur cet ordinateur · 750 Ko par ticket</span>
      </div>
      <ErrorMessage error={error} />
      <Files
        links={links}
        remove={(index) => {
          if (!disabled) attach({ ...links, files: links.files.filter((_, i) => i !== index) })
        }}
      />
    </div>
  )
}
