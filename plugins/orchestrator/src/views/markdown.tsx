import { cssVar } from "@chatgpt-mod/ui"
import type { ReactNode } from "react"

import { heading, stack } from "./presentation.tsx"

const code = {
  fontFamily: cssVar("font-mono"),
  fontSize: "0.95em",
  background: cssVar("fill-hover"),
  borderRadius: cssVar("radius-xs"),
  padding: "1px 4px",
}

// Keep untrusted HTML, links and images as text in the renderer.
const inline = (line: string) =>
  line.split(/(`[^`]+`|\*\*[^*]+\*\*)/gu).map((part, index) => {
    if (index % 2 === 0) return part
    return part.startsWith("`") ? (
      <code key={index} style={code}>
        {part.slice(1, -1)}
      </code>
    ) : (
      <strong key={index}>{part.slice(2, -2)}</strong>
    )
  })

const bullet = /^\s*[-*+] +/u
const numbered = /^\s*\d+[.)] +/u
const markers = [bullet, numbered]

const textLine = (line: string, key: number) => {
  const title = /^#{1,6} +/u
  if (title.test(line)) {
    return (
      <h4 key={key} style={heading}>
        {inline(line.replace(title, ""))}
      </h4>
    )
  }
  return <div key={key}>{inline(line)}</div>
}

const list = (items: string[], key: number, marker: RegExp) => {
  const ordered = marker === numbered
  const List = ordered ? "ol" : "ul"
  return (
    <List
      key={key}
      style={{ margin: 0, paddingInlineStart: 20, listStyle: ordered ? "decimal" : "disc" }}
    >
      {items.map((item, index) => (
        <li key={index}>{inline(item.replace(marker, ""))}</li>
      ))}
    </List>
  )
}

const blocks = (text: string) => {
  const lines = text.split(/\r?\n/u)
  const result: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const start = i
    const line = lines[i] ?? ""
    i++
    if (line.trim() === "") continue
    const marker = markers.find((pattern) => pattern.test(line))
    if (line.startsWith("```")) {
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) i++
      result.push(
        <pre key={start} style={{ ...code, whiteSpace: "pre-wrap", margin: 0, padding: 8 }}>
          <code>{lines.slice(start + 1, i).join("\n")}</code>
        </pre>,
      )
      i++
    } else if (marker === undefined) {
      result.push(textLine(line, start))
    } else {
      while (marker.test(lines[i] ?? "")) i++
      result.push(list(lines.slice(start, i), start, marker))
    }
  }
  return result
}

export const Markdown = ({ text }: { readonly text: string }) => (
  <div style={{ ...stack, gap: 6, lineHeight: 1.5, userSelect: "text", overflowWrap: "anywhere" }}>
    {blocks(text)}
  </div>
)
