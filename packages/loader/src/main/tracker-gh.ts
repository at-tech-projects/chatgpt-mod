import { execFile } from "node:child_process"

import type { TrackerReply } from "@chatgpt-mod/protocol"
import { Effect } from "effect"

import { unavailable } from "./tracker-files.ts"

type Output = { readonly stdout: string; readonly failed: boolean }

/** gh owns authentication. No shell, ticket text on stdin only, stderr never crosses the bridge. */
export const runGh = (args: readonly string[], input: string | undefined) =>
  Effect.callback<Output, "Unavailable">((resume) => {
    const child = execFile(
      "gh",
      args,
      // Leave room for both preflight and mutation within the bridge's 30-second deadline.
      { windowsHide: true, timeout: 12_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error?.code === "ENOENT") resume(Effect.fail(unavailable()))
        else resume(Effect.succeed({ stdout, failed: error !== null }))
      },
    )
    // A missing executable or early CLI exit can close the pipe before the callback.
    child.stdin?.on("error", () => {}).end(input)
  })

const rejection = (status: number): Extract<TrackerReply, { _tag: "Error" }>["code"] | null => {
  switch (status) {
    case 401:
    case 403:
      return "PermissionDenied"
    case 409:
    case 412:
      return "Conflict"
    case 400:
    case 422:
      return "InvalidRequest"
    case 404:
    case 429:
      return "Unavailable"
    default:
      return null
  }
}

const metadata = (headers: string) => ({
  next: /^link:[^\r\n]*;[ \t]*rel[ \t]*=[ \t]*(?:"next"|next)[ \t]*(?:[,;]|$)/imu.test(headers),
  // If-Match requires a strong entity tag.
  etag: /^etag:[ \t]*("[!#-~]+")[ \t]*$/imu.exec(headers)?.[1],
})

export const githubApi = (
  run: typeof runGh,
  method: "GET" | "POST" | "PATCH",
  path: string,
  payload?: object,
  etag?: string,
) =>
  Effect.gen(function* () {
    const args = ["api", "--hostname", "github.com", "--include", "--method", method, path]
    if (etag !== undefined) args.push("-H", "If-Match: " + etag)
    if (payload !== undefined) args.push("--input", "-", "-H", "Content-Type: application/json")
    const { stdout, failed } = yield* run(args, JSON.stringify(payload))
    const match = /^(HTTP\/[\d.]+ (\d{3})[^\n]*\n(?:[^\r\n]+\r?\n)*)\r?\n(.*)$/su.exec(stdout)
    const status = Number(match?.[2])
    const rejected = rejection(status)
    if (rejected !== null) return yield* Effect.fail(rejected)
    const [, headers, , body] = match ?? []
    if (
      failed ||
      status !== (method === "POST" ? 201 : 200) ||
      headers === undefined ||
      body === undefined
    )
      return yield* Effect.fail(method === "GET" ? unavailable() : ("Unconfirmed" as const))
    return { body, ...metadata(headers) }
  })
