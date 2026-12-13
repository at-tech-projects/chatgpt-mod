/** GitHub-flavoured Markdown tables, shared by the renderer and the short previews. */

type Alignment = "left" | "center" | "right" | undefined

// Unescaped pipes separate cells. Escaped pipes stay in the text without their backslash.
const separator = /(?<!\\)\|/u

/** Cells of one table row, without the optional outer pipes. */
export const tableCells = (row: string) =>
  row
    .trim()
    .replace(/^\|/u, "")
    .replace(/(?<!\\)\|$/u, "")
    .split(separator)
    .map((cell) => cell.trim().replaceAll("\\|", "|"))

const delimiterCell = /^:?-+:?$/u

/** A delimiter row such as `|---|:--:|`: only dashes, with optional colons for alignment. */
export const isDelimiterRow = (line: string) =>
  line.includes("-") &&
  /^[\s|:-]+$/u.test(line) &&
  tableCells(line).every((cell) => delimiterCell.test(cell))

const alignment = (cell: string): Alignment => {
  const left = cell.startsWith(":")
  const right = cell.endsWith(":")
  if (left && right) return "center"
  if (right) return "right"
  return left ? "left" : undefined
}

export interface Table {
  readonly header: ReadonlyArray<string>
  readonly align: ReadonlyArray<Alignment>
  readonly rows: ReadonlyArray<ReadonlyArray<string>>
  /** Index of the first line after the table. */
  readonly next: number
}

// Like GitHub, a body row is padded or cut to the header's width. The table ends at a blank line or
// at the start of another block, so a line without pipes is still a one-cell row.
const otherBlock = /^\s*(?:#{1,6} |[-*+] |\d+[.)] |```|>)/u
const bodyRow = (line: string | undefined) =>
  line !== undefined && line.trim() !== "" && !otherBlock.test(line)
const fit = (cells: ReadonlyArray<string>, width: number) =>
  Array.from({ length: width }, (_, index) => cells[index] ?? "")

/** The table starting at `start`, if its header and delimiter rows agree on the column count. */
export const tableAt = (lines: ReadonlyArray<string>, start: number): Table | undefined => {
  const head = lines[start] ?? ""
  const delimiter = lines[start + 1] ?? ""
  if (!head.includes("|") || !isDelimiterRow(delimiter)) return undefined
  const header = tableCells(head)
  const marks = tableCells(delimiter)
  if (header.length !== marks.length) return undefined
  let next = start + 2
  const rows: Array<ReadonlyArray<string>> = []
  while (bodyRow(lines[next])) {
    rows.push(fit(tableCells(lines[next] ?? ""), header.length))
    next++
  }
  return { header, align: marks.map(alignment), rows, next }
}
