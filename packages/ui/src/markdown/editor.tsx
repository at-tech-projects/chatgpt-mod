import type { Editor } from "@tiptap/core"
import { type RefObject, useLayoutEffect, useRef, useState } from "react"

import { UiStyles } from "../styles/index.tsx"
import { createDocument, setLabel, setMarkdown } from "./document.ts"
import { selectionOf, SelectionTools } from "./selection.tsx"

export interface MarkdownEditorProps {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly disabled?: boolean
  readonly placeholder?: string
  readonly onFiles?: (files: FileList) => void
}

const useContent = (
  instance: RefObject<Editor | null>,
  last: RefObject<string>,
  props: MarkdownEditorProps,
  setTarget: (v: null) => void,
) => {
  useLayoutEffect(() => {
    if (instance.current) setLabel(instance.current, props.label)
  }, [props.label])
  useLayoutEffect(() => {
    const editor = instance.current
    if (!editor) return
    if (last.current !== props.value) {
      last.current = props.value
      setMarkdown(editor, props.value)
      setTarget(null)
    }
    if (editor.isEditable === (props.disabled === true))
      editor.setEditable(props.disabled !== true, false)
  }, [props.disabled, props.value])
}
const useDocument = (props: MarkdownEditorProps) => {
  const current = useRef(props)
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<Editor | null>(null)
  const last = useRef(props.value)
  const [target, setTarget] = useState<ReturnType<typeof selectionOf>>(null)
  useLayoutEffect(() => {
    current.current = props
  })
  useLayoutEffect(() => {
    if (!host.current) return
    const { label, value, disabled = false } = current.current
    const editor = createDocument({
      element: host.current,
      label,
      value,
      disabled,
      onChange: (text) => {
        last.current = text
        current.current.onChange(text)
      },
      onFiles: (files) => {
        current.current.onFiles?.(files)
      },
      selection: (next) => {
        setTarget(selectionOf(next))
      },
    })
    instance.current = editor
    return () => {
      instance.current = null
      editor.destroy()
    }
  }, [])
  useContent(instance, last, props, setTarget)
  return {
    host,
    target,
    close: () => {
      setTarget(null)
    },
  }
}

export const MarkdownEditor = (props: MarkdownEditorProps) => {
  const { host, target, close } = useDocument(props)
  return (
    <div
      className="cgm-md"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close()
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && target) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
    >
      <UiStyles />
      <div className="cgm-md-label">{props.label}</div>
      <div
        className="cgm-md-viewport"
        ref={host}
        data-placeholder={props.value === "" ? props.placeholder : undefined}
      />
      {target && props.disabled !== true && <SelectionTools target={target} close={close} />}
    </div>
  )
}
