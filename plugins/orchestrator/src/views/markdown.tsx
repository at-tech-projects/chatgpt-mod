import { cssVar } from "@chatgpt-mod/ui"
import type { ReactNode } from "react"

import { type Table, tableAt } from "./markdown-table.ts"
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
  line.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/gu).map((part, index) => {
    if (index % 2 === 0) return part
    return part.startsWith("`") ? (
      <code key={index} style={code}>
        {part.slice(1, -1)}
      </code>
    ) : part.startsWith("**") ? (
      <strong key={index}>{part.slice(2, -2)}</strong>
    ) : (
      <em key={index}>{part.slice(1, -1)}</em>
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

const cell = {
  border: "1px solid " + cssVar("border"),
  padding: "4px 8px",
  verticalAlign: "top",
}

// Wide tables scroll inside the panel instead of widening it.
const table = ({ header, align, rows }: Table, key: number) => (
  <div key={key} style={{ overflowX: "auto", maxWidth: "100%" }}>
    <table style={{ borderCollapse: "collapse", fontSize: "inherit", lineHeight: 1.4 }}>
      <thead>
        <tr>
          {header.map((text, index) => (
            <th
              key={index}
              scope="col"
              style={{
                ...cell,
                textAlign: align[index] ?? "left",
                fontWeight: cssVar("font-weight-semibold"),
              }}
            >
              {inline(text)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, line) => (
          <tr key={line}>
            {row.map((text, index) => (
              <td key={index} style={{ ...cell, textAlign: align[index] }}>
                {inline(text)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)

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
    const grid = tableAt(lines, start)
    if (grid) {
      result.push(table(grid, start))
      i = grid.next
    } else if (line.startsWith("```")) {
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
