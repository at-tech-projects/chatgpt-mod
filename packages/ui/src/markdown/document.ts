import { Editor, Node, type JSONContent } from "@tiptap/core"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { TableKit } from "@tiptap/extension-table"
import { Markdown } from "@tiptap/markdown"
import { StarterKit } from "@tiptap/starter-kit"

// Keep remote references round-trippable without ever loading their targets.
const attachment = Node.create({
  name: "image",
  inline: true,
  group: "inline",
  atom: true,
  addAttributes: () => ({ alt: { default: "" }, raw: { default: "" } }),
  parseMarkdown: (token) => ({ type: "image", attrs: { alt: token.text ?? "", raw: token.raw } }),
  renderMarkdown: (node) => String(node.attrs?.["raw"] ?? ""),
  renderHTML: ({ node }) => [
    "span",
    { class: "cgm-md-reference" },
    String(node.attrs["alt"] ?? "") || "Image distante",
  ],
})

// StarterKit unwraps a lone image as a block. Our reference is inline and needs its paragraph.
const kit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name !== "paragraph") return extension
      return extension.extend({
        parseMarkdown(token, helpers) {
          const { tokens } = token
          if (tokens?.length === 1 && tokens[0]?.type === "image")
            return helpers.createNode("paragraph", undefined, helpers.parseInline(tokens))
          return this.parent?.(token, helpers) ?? []
        },
      })
    })
  },
})

export const validLink = (href: string) => /^https?:\/\/[^\s]+$/iu.test(href)

// Match inline code first so tags inside it stay untouched. Include the entity
// form because Tiptap serializes literal angle brackets as &lt; and &gt;.
const inlineCode = /(`+)[^`\n]*\1/u
const htmlTag = /(?:<|&lt;)(?=[!/?a-z])(?:[^<>]*?(?:>|&gt;))?/u
const urlBetweenTags = /(?<=>|&gt;)(?:https?:\/\/|www\.)[^\s<]*?(?=(?:<|&lt;)\/)/u
const literals = new RegExp(
  [inlineCode, htmlTag, urlBetweenTags].map((pattern) => pattern.source).join("|"),
  "giu",
)

// Marked recognizes URLs before Tiptap decodes entities, even with the
// editor's automatic linking turned off.
const literalTags = (text: string) =>
  text.replaceAll(literals, (part) => {
    if (part.startsWith("`")) return part
    return part.replaceAll("<", "&lt;").replaceAll(/[:.@]/gu, (char) => `&#${char.codePointAt(0)};`)
  })

const literal = (text: string) => {
  const source = text.replaceAll(/\r\n?/gu, "\n")
  let fence = ""
  let offset = 0
  let result = ""
  for (const match of source.matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gmu)) {
    const [line, marker = "", info = ""] = match
    if (fence === "") {
      if (marker.startsWith("`") && info.includes("`")) continue
      // Tiptap requires the opening marker at the beginning of the code token.
      result += literalTags(source.slice(offset, match.index)) + line.trimStart()
      fence = marker
    } else {
      if (!marker.startsWith(fence) || info.trim() !== "") continue
      result += source.slice(offset, match.index) + line
      fence = ""
    }
    offset = match.index + line.length
  }
  const rest = source.slice(offset)
  return result + (fence === "" ? literalTags(rest) : rest)
}

const extensions = () => [
  kit.configure({
    link: { autolink: false, linkOnPaste: false, openOnClick: false, isAllowedUri: validLink },
    trailingNode: false,
    underline: false,
  }),
  Markdown,
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit,
  attachment,
]

type Handlers = {
  element: HTMLElement
  label: string
  value: string
  disabled: boolean
  onChange: (text: string) => void
  onFiles: (files: FileList) => void
  selection: (editor: Editor) => void
}

const insertMarkdown = (editor: Editor, text: string) => {
  const nodes = editor.markdown?.parse(literal(text)).content
  if (!nodes || nodes.length === 0) return
  const [first] = nodes
  const content: JSONContent[] =
    nodes.length === 1 && first?.type === "paragraph" ? (first.content ?? []) : nodes
  if (content.length > 0) editor.commands.insertContent(content)
}

const paste = (editor: Editor, clipboard: DataTransfer, files: Handlers["onFiles"]) => {
  if (clipboard.files.length > 0) {
    files(clipboard.files)
    return
  }
  const text = clipboard.getData("text/markdown") || clipboard.getData("text/plain")
  if (!text) return
  if (editor.isActive("codeBlock") || editor.isActive("code")) {
    editor.view.dispatch(editor.state.tr.insertText(text))
    return
  }
  insertMarkdown(editor, text)
}

export const setMarkdown = (editor: Editor, value: string) => {
  editor.commands.setContent(literal(value), { contentType: "markdown", emitUpdate: false })
}

const attributes = (label: string) => ({
  role: "textbox",
  "aria-multiline": "true",
  "aria-label": label,
  class: "cgm-md-document",
})

export const setLabel = (editor: Editor, label: string) => {
  if (editor.view.dom.getAttribute("aria-label") !== label)
    editor.setOptions({
      editorProps: { ...editor.options.editorProps, attributes: attributes(label) },
    })
}

export const createDocument = (handlers: Handlers): Editor => {
  const editor: Editor = new Editor({
    element: handlers.element,
    content: literal(handlers.value),
    contentType: "markdown",
    editable: !handlers.disabled,
    extensions: extensions(),
    injectCSS: false,
    editorProps: {
      attributes: attributes(handlers.label),
      handleDOMEvents: {
        paste: (_, event) => {
          event.preventDefault()
          if (editor.isEditable && event.clipboardData)
            paste(editor, event.clipboardData, handlers.onFiles)
          return true
        },
        drop: (_, event) => {
          const files = event.dataTransfer?.files
          if (!files || files.length === 0) return false
          event.preventDefault()
          if (editor.isEditable) handlers.onFiles(files)
          return true
        },
      },
      transformPastedHTML: () => "",
    },
    onUpdate: ({ editor: instance }) => {
      handlers.onChange(instance.getMarkdown())
    },
    onSelectionUpdate: ({ editor: instance }) => {
      handlers.selection(instance)
    },
    onFocus: ({ editor: instance }) => {
      handlers.selection(instance)
    },
  })
  return editor
}
