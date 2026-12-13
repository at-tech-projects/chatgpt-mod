import type { Editor } from "@tiptap/core"
import { useLayoutEffect, useRef, useState } from "react"

import { Button } from "../controls/button.tsx"
import { TextField } from "../fields/field.tsx"
import { validLink } from "./document.ts"

type Target = { editor: Editor; from: number; to: number }
export const selectionOf = (editor: Editor): Target | null => {
  const { from, to, empty } = editor.state.selection
  return empty || !editor.isEditable ? null : { editor, from, to }
}

const tools = [
  ["Gras", "bold", (editor: Editor) => editor.chain().focus().toggleBold().run()],
  ["Italique", "italic", (editor: Editor) => editor.chain().focus().toggleItalic().run()],
  [
    "Titre",
    "heading",
    (editor: Editor) => editor.chain().focus().toggleHeading({ level: 2 }).run(),
  ],
  ["Liste", "bulletList", (editor: Editor) => editor.chain().focus().toggleBulletList().run()],
  ["Tâche", "taskList", (editor: Editor) => editor.chain().focus().toggleTaskList().run()],
  ["Code", "code", (editor: Editor) => editor.chain().focus().toggleCode().run()],
  [
    "Tableau",
    "table",
    (editor: Editor) =>
      editor
        .chain()
        .focus()
        .insertContentAt(editor.state.selection.$to.end(), {
          type: "table",
          content: ["tableHeader", "tableCell"].map((type) => ({
            type: "tableRow",
            content: [0, 1].map(() => ({ type, content: [{ type: "paragraph" }] })),
          })),
        })
        .run(),
  ],
] as const

const position = (bar: HTMLElement, { editor, from, to }: Target) => {
  if (editor.isDestroyed) return
  const doc = bar.ownerDocument
  const selected = doc.getSelection()
  const range = selected && selected.rangeCount > 0 ? selected.getRangeAt(0) : undefined
  const rect = range?.getBoundingClientRect() ?? editor.view.dom.getBoundingClientRect()
  const { width, height } = bar.getBoundingClientRect()
  const x = Math.min(
    doc.documentElement.clientWidth - width - 8,
    rect.left + (rect.width - width) / 2,
  )
  const y = rect.top - height - 8
  bar.style.left = Math.max(8, x) + "px"
  bar.style.top = Math.max(8, y < 8 ? rect.bottom + 8 : y) + "px"
  bar.hidden = editor.state.selection.from !== from || editor.state.selection.to !== to
}

const LinkField = ({ editor, close }: { editor: Editor; close: () => void }) => {
  const initial: unknown = editor.getAttributes("link")["href"]
  const [url, setUrl] = useState(typeof initial === "string" ? initial : "")
  const save = () => {
    if (!validLink(url.trim())) return
    editor.chain().focus().setLink({ href: url.trim() }).run()
    close()
  }
  return (
    <>
      <TextField
        autoFocus
        aria-label="Adresse du lien"
        placeholder="https://"
        value={url}
        onChange={setUrl}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            save()
          }
        }}
      />
      <Button size="sm" disabled={!validLink(url.trim())} onClick={save}>
        Appliquer
      </Button>
      {editor.isActive("link") && (
        <Button
          size="sm"
          onClick={() => {
            editor.chain().focus().unsetLink().run()
            close()
          }}
        >
          Délier
        </Button>
      )}
    </>
  )
}

const usePosition = (target: Target, link: boolean) => {
  const bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = bar.current
    if (!element) return
    if (typeof element.showPopover === "function" && !element.matches(":popover-open"))
      element.showPopover()
    const update = () => {
      position(element, target)
    }
    update()
    const doc = element.ownerDocument
    doc.addEventListener("scroll", update, true)
    return () => {
      doc.removeEventListener("scroll", update, true)
    }
  }, [target, link])
  return bar
}
export const SelectionTools = ({ target, close }: { target: Target; close: () => void }) => {
  const [link, setLink] = useState(false)
  const bar = usePosition(target, link)
  const { editor } = target
  return (
    <div
      ref={bar}
      className="cgm-md-tools"
      role="toolbar"
      aria-label="Mise en forme"
      popover="manual"
      onMouseDown={(event) => {
        if (!link) event.preventDefault()
      }}
    >
      {link ? (
        <LinkField editor={editor} close={close} />
      ) : (
        <>
          {tools.map(([label, mark, apply]) => (
            <Button
              key={mark}
              size="sm"
              variant="ghost"
              aria-pressed={editor.isActive(mark)}
              selected={editor.isActive(mark)}
              onClick={() => {
                apply(editor)
                close()
              }}
            >
              {label}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            icon="link"
            onClick={() => {
              setLink(true)
            }}
          >
            Lien
          </Button>
        </>
      )}
    </div>
  )
}
