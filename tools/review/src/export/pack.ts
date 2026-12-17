import { strToU8, zipSync } from "fflate"

import { pixels, type Note } from "../model.ts"
import { number, prompt, type Item } from "./prompt.ts"

const bytes = async (hash: string) => {
  const response = await fetch("/image/" + hash)
  if (!response.ok) throw new Error("Capture introuvable")
  return new Uint8Array(await response.arrayBuffer())
}
function canvas(width: number, height: number) {
  const element = document.createElement("canvas")
  element.width = width
  element.height = height
  const ctx = element.getContext("2d")
  if (!ctx) throw new Error("Canvas indisponible")
  return ctx
}
const encode = async (ctx: CanvasRenderingContext2D) => {
  const blob = await new Promise<Blob>((resolve, reject) => {
    ctx.canvas.toBlob((value) => {
      if (value) resolve(value)
      else reject(new Error("PNG indisponible"))
    })
  })
  return new Uint8Array(await blob.arrayBuffer())
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
function mark(ctx: CanvasRenderingContext2D, image: ImageBitmap, note: Note, index: number) {
  if (!note.zone) return
  const { width: w, height: h } = image
  const p = pixels(note.zone, w, h)
  const x = clamp(p.x, 14, w - 14),
    y = clamp(p.y, 14, h - 14)
  ctx.strokeStyle = "#ff6239"
  ctx.fillStyle = "#e54417"
  ctx.lineWidth = 3
  ctx.strokeRect(p.x, p.y, p.width, p.height)
  ctx.beginPath()
  ctx.arc(x, y, 13, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = "white"
  ctx.font = "bold 14px sans-serif"
  ctx.textAlign = "center"
  ctx.fillText(String(index + 1), x, y + 5)
  const left = Math.max(0, p.x - 76),
    top = Math.max(0, p.y - 76)
  const width = Math.min(w - left, p.width + 152)
  const height = Math.min(h - top, p.height + 152)
  const crop = canvas(width, height)
  crop.drawImage(image, -left, -top)
  return crop
}

type Files = Record<string, Uint8Array>
const include = async (files: Files, item: Item, i: number) => {
  const dir = number(i) + "/"
  const { shot, review } = item
  const data = await bytes(shot.hash)
  if (item.companion)
    files[dir + (shot.isolated ? "contexte.png" : "isole.png")] = await bytes(item.companion.hash)
  files[dir + "original.png"] = data
  if (item.alternate) files[dir + "autre-theme.png"] = await bytes(item.alternate.hash)
  if (shot.previous !== null) files[dir + "avant.png"] = await bytes(shot.previous)
  const image = await createImageBitmap(new Blob([new Uint8Array(data)]))
  try {
    const ctx = canvas(image.width, image.height)
    ctx.drawImage(image, 0, 0)
    if (shot.bounds) {
      const p = pixels(shot.bounds, image.width, image.height)
      const crop = canvas(Math.max(1, p.width), Math.max(1, p.height))
      crop.drawImage(image, -p.x, -p.y)
      files[dir + "cible.png"] = await encode(crop)
    }
    await Promise.all(
      review.notes.map(async (n, index) => {
        const crop = mark(ctx, image, n, index)
        if (crop) files[dir + "zone-" + String(index + 1) + ".png"] = await encode(crop)
      }),
    )
    files[dir + "annote.png"] = await encode(ctx)
  } finally {
    image.close()
  }
}
export const pack = async (items: Item[]) => {
  const files: Files = {
    "PROMPT.md": strToU8(prompt(items)),
    "manifest.json": strToU8(
      JSON.stringify(
        items.map((item, index) => ({ folder: number(index), ...item })),
        null,
        2,
      ),
    ),
  }
  // Decode one full-resolution image at a time to keep large batches within memory.
  await items.reduce(async (prev, item, i) => {
    await prev
    await include(files, item, i)
  }, Promise.resolve())
  return new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: "application/zip" })
}
