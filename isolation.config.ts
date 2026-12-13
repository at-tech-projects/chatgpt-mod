import { realpathSync } from "node:fs"
import { pathToFileURL } from "node:url"

import type { RuleTester } from "oxlint/plugins-dev"

type Rule = Parameters<RuleTester["run"]>[1]

// Use the checked-in config as the root, including when Oxlint runs from a subdirectory.
const root = new URL(".", import.meta.url)
const physicalRoot = new URL(`${pathToFileURL(realpathSync.native(root)).href}/`)
const normalize = (path: string) => path.replaceAll("\\", "/")
const drivePath = /^[a-z]:\//iu
const filesystemPath = (path: string) =>
  normalize(path)
    .replace(/^\/\/\?\/UNC\//iu, "//")
    .replace(/^\/\/\?\//u, "")
const asFileUrlPath = (path: string) => (drivePath.test(path) ? "/" + path : path)
const windowsRoot = drivePath.test(root.pathname.slice(1)) || root.host !== ""
const key = (url: URL) => (windowsRoot ? url.href.toLowerCase() : url.href)
const owner = (path: string) =>
  /^(?:plugins\/examples|plugins|packages|apps)\/[^/]+\//u.exec(path)?.[0]

const pluginImports = new Set(["@chatgpt-mod/sdk", "@chatgpt-mod/ui", "effect", "react"])
const workspacePackage = /^(?:npm:)?@chatgpt-mod\//u

const workspaceFile = (input: string) => {
  const file = new URL(asFileUrlPath(filesystemPath(input)), root)
  if (key(file).startsWith(key(root))) return { base: root, file }

  // Oxlint and Node can use different names for the same Windows directory (8.3).
  try {
    const physicalFile = new URL(pathToFileURL(realpathSync.native(file)).href)
    if (key(physicalFile).startsWith(key(physicalRoot)))
      return { base: physicalRoot, file: physicalFile }
  } catch {
    // Virtual or missing files have no physical path to compare.
  }
  return null
}

const importPolicy = (input: string) => {
  const location = workspaceFile(input)
  if (location === null) return
  const { base, file } = location
  const fileKey = key(file)
  const workspace = owner(fileKey.slice(key(base).length))
  if (workspace === undefined) return
  const directory = new URL(workspace, base)
  const directoryKey = key(directory)
  const pluginSource =
    (workspace.startsWith("plugins/") || workspace === "apps/preview/") &&
    fileKey.startsWith(directoryKey + "src/")
  return (source: string) => {
    const path = filesystemPath(source)
    if (/(?:^|\/|npm:)@chatgpt-mod\/plugin-/iu.test(path)) return true
    if (path.startsWith("plugins/")) return true
    if (!/^(?:\.{1,2}\/|\/|file:|[a-z]:\/)/iu.test(path))
      return pluginSource && !pluginImports.has(path)
    const urlPath = asFileUrlPath(path)
    if (!URL.canParse(urlPath, file)) return true
    const target = key(new URL(urlPath, file))
    return !target.startsWith(directoryKey) || target.includes("/node_modules/")
  }
}

const isolation: Rule = {
  create(context) {
    const forbidden = importPolicy(context.filename)
    if (forbidden === undefined) return {}
    const check = (node: { value?: unknown; range: [number, number] }) => {
      if (typeof node.value === "string" && forbidden(node.value)) {
        context.report({
          node,
          message: "Keep imports inside the workspace. Plugins are isolated (ADR 0034).",
        })
      }
    }

    return {
      ImportDeclaration(node) {
        check(node.source)
      },
      ExportAllDeclaration(node) {
        check(node.source)
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node.source)
      },
      TSImportType(node) {
        // Oxlint's package rules cover declarations and literal dynamic imports, not inline types.
        if (typeof node.source.value === "string" && workspacePackage.test(node.source.value)) {
          context.report({
            node: node.source,
            message: "Use a top-level type import so the workspace dependency can be verified.",
          })
        } else check(node.source)
      },
      TSExternalModuleReference(node) {
        check(node.expression)
      },
      ImportExpression(node) {
        if (node.source.type === "Literal") check(node.source)
        else {
          context.report({
            node,
            message: "Use a literal import so the target workspace can be verified.",
          })
        }
      },
    }
  },
}

export default { meta: { name: "workspace" }, rules: { isolation } }
