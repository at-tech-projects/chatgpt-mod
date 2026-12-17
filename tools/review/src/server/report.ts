import { Schema } from "effect"

import type { Shot } from "../model.ts"
import { bounds } from "./bounds.ts"

const attachment = Schema.Struct({
  name: Schema.String,
  contentType: Schema.String,
  body: Schema.optional(Schema.String),
})
const result = Schema.Struct({ status: Schema.String, attachments: Schema.Array(attachment) })
const spec = Schema.Struct({
  file: Schema.String,
  title: Schema.String,
  tests: Schema.Array(Schema.Struct({ results: Schema.Array(result) })),
})
const suite = Schema.Struct({
  specs: Schema.Array(spec),
  suites: Schema.optional(Schema.Array(Schema.Unknown)),
})
const decode = Schema.decodeUnknownSync(suite)
const digest = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex")
export type Capture = { shot: Shot; image: Uint8Array }
const metadata = (file: string, title: string) => {
  const [prefix, sub] = file.split("/test/playwright/")
  const plugin = prefix?.replace(/^plugins\//u, "") ?? file
  const folder = (sub ?? file).split("/").slice(0, -1).join("/")
  const theme = title.match(/ · (dark|light)$/u)?.[1] ?? "default"
  const name = title.replace(/ · (dark|light)$/u, "")
  const group = digest(JSON.stringify([file, name]))
  return { group, plugin, folder, title: name, theme, file, id: digest(group + theme) }
}

// Resolve only paths found in the repository. Never read a path supplied by a report.
export const sources = () => {
  const files = new Set(new Bun.Glob("plugins/**/src/**/*.tsx").scanSync("."))
  return (file: string) => {
    const [prefix, sub] = file.split("/test/playwright/")
    if (sub === undefined || prefix === undefined) return ""
    const module = sub.split("/").slice(0, -1).join("/")
    const candidates = [
      prefix + "/src/" + module + ".tsx",
      prefix + "/src/views/" + module + ".tsx",
    ]
    return candidates.filter((path) => files.has(path)).join(" ou ")
  }
}

const attachmentText = (item: typeof result.Type, name: string) => {
  const encoded = item.attachments.find((a) => a.name === name)?.body
  return encoded === undefined
    ? ""
    : new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.codePointAt(0) ?? 0))
}
const png = (body: string) => {
  const image = Uint8Array.from(atob(body), (c) => c.codePointAt(0) ?? 0)
  const data = new DataView(image.buffer)
  if (data.getUint32(0) !== 0x89504e47 || data.getUint32(12) !== 0x49484452)
    throw new Error("Invalid PNG")
  return { image, width: data.getUint32(16), height: data.getUint32(20) }
}

const componentSchema = Schema.Struct({
  name: Schema.String,
  source: Schema.String,
  url: Schema.String,
  selector: Schema.String,
  aria: Schema.String,
  context: Schema.Unknown,
  isolated: Schema.Unknown,
})
const parseComponent = Schema.decodeUnknownSync(Schema.fromJsonString(componentSchema))
const pair = (last: typeof result.Type, row: Capture): Capture[] => {
  const encoded = last.attachments.find((a) => a.name === "review-isolated")?.body
  const raw = attachmentText(last, "review-component")
  if (encoded === undefined || !raw) return [row]
  const meta = parseComponent(raw)
  const common = {
    ...row.shot,
    source: meta.source,
    component: meta.name,
    scene: meta.url,
    paired: true,
  }
  const { image, width, height } = png(encoded)
  return [
    { image: row.image, shot: { ...common, appearance: JSON.stringify(meta.context, null, 2) } },
    {
      image,
      shot: {
        ...common,
        id: digest(common.id + ":isolated"),
        isolated: true,
        width,
        height,
        hash: digest(encoded),
        bounds: null,
        target: meta.selector,
        aria: meta.aria,
        appearance: JSON.stringify(meta.isolated, null, 2),
      },
    },
  ]
}

export function captures(input: unknown, resolve: (file: string) => string, created: string) {
  const rows: Capture[] = []
  const visit = (node: unknown) => {
    const { specs, suites } = decode(node)
    for (const item of specs)
      for (const test of item.tests) {
        const last = test.results.at(-1)
        if (last?.status !== "passed") continue
        const images = last.attachments.filter(
          (a) =>
            a.name !== "review-isolated" && a.contentType === "image/png" && a.body !== undefined,
        )
        images.forEach((a, i) => {
          if (a.body === undefined) return
          const { width, height, image } = png(a.body)
          const title =
            images.length === 1
              ? item.title
              : item.title.replace(/( · (?:dark|light))?$/u, " · " + String(i + 1) + "$1")
          const shot = {
            ...metadata(item.file, title),
            paired: false,
            isolated: false,
            scene: "",
            component: "",
            appearance: "",
            source: resolve(item.file),
            width,
            height,
            created,
            previous: null,
            hash: digest(a.body),
            bounds: bounds(attachmentText(last, "review-bounds"), width, height),
            target: attachmentText(last, "review-target"),
            aria: attachmentText(last, "review-aria"),
          }
          rows.push(...pair(last, { shot, image }))
        })
      }
    suites?.forEach(visit)
  }
  const report = Schema.decodeUnknownSync(Schema.Struct({ suites: Schema.Array(Schema.Unknown) }))(
    input,
  )
  report.suites.forEach(visit)
  if (rows.length === 0) throw new Error("No successful component test attached a PNG")
  if (new Set(rows.map((r) => r.shot.id)).size !== rows.length)
    throw new Error("Duplicate component titles in one file")
  return rows
}
