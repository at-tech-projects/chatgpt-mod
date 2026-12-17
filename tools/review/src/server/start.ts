import { api, html } from "./http.ts"
import type { Capture } from "./report.ts"
import { storage } from "./storage.ts"

const asset = (file: string) => import.meta.dir + "/../ui/" + file
const build = async () => {
  const result = await Bun.build({
    entrypoints: [asset("main.tsx"), asset("app.css")],
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  })
  const script = result.outputs.find((f) => f.path.endsWith(".js"))
  const css = result.outputs.find((f) => f.path.endsWith(".css"))
  if (!result.success || !script || !css)
    throw new AggregateError(result.logs, "Review build failed")
  return { script, css }
}
export const start = async (
  port: number,
  dir: string,
  source: Capture[] | (() => Promise<Capture[]>),
) => {
  const origin = "http://127.0.0.1:" + String(port)
  const db = storage(dir + "/reviews.sqlite")
  try {
    const rows = typeof source === "function" ? await source() : source
    const { script, css } = await build()
    const shots = db.catalog(rows)
    const route = api(db, shots, dir, origin)
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port,
      maxRequestBodySize: 128 * 1024 * 1024,
      fetch(request) {
        const path = new URL(request.url).pathname
        if (request.headers.get("host") !== new URL(origin).host)
          return new Response(null, { status: 403 })
        if (path === "/")
          return new Response(html, {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
            },
          })
        if (path === "/favicon.ico") return new Response(null, { status: 204 })
        if (path === "/app.js") return new Response(script)
        if (path === "/app.css") return new Response(css)
        return route(request)
      },
    })
    return {
      origin,
      count: shots.length,
      stop: async () => {
        await server.stop(true)
        db.close()
      },
    }
  } catch (error) {
    db.close()
    throw error
  }
}
