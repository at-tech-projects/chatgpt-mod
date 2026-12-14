// Prints the native binary of the @openai/codex package installed under the given prefix.
// The npm launcher would wrap it in Node, and the session tests need the executable itself.
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

const targets = {
  "win32-x64": "x86_64-pc-windows-msvc",
  "win32-arm64": "aarch64-pc-windows-msvc",
  "darwin-x64": "x86_64-apple-darwin",
  "darwin-arm64": "aarch64-apple-darwin",
  "linux-x64": "x86_64-unknown-linux-musl",
  "linux-arm64": "aarch64-unknown-linux-musl",
}
const platform = process.platform + "-" + process.arch
const target = targets[platform]
if (target === undefined) throw new Error("No Codex CLI build for " + platform)
const prefix = path.resolve(process.argv[2] ?? ".")
const require = createRequire(path.join(prefix, "package.json"))
const root = path.dirname(require.resolve("@openai/codex-" + platform + "/package.json"))
const binary = path.join(
  root,
  "vendor",
  target,
  "bin",
  process.platform === "win32" ? "codex.exe" : "codex",
)
if (!existsSync(binary)) throw new Error("Missing " + binary)
console.log(binary)
