import { realpathSync } from "node:fs"
import { pathToFileURL } from "node:url"

import type { RuleTester } from "oxlint/plugins-dev"

type Rule = Parameters<RuleTester["run"]>[1]
type CreateRule = NonNullable<Rule["create"]>
type Context = Parameters<CreateRule>[0]
type Call = Parameters<NonNullable<ReturnType<CreateRule>["CallExpression"]>>[0]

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
  path.startsWith("tools/review/")
    ? "tools/review/"
    : /^(?:plugins\/examples|plugins|packages|apps)\/[^/]+\//u.exec(path)?.[0]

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
    if (workspace === "tools/review/" && workspacePackage.test(path)) return true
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

const isModuleCall = (context: Context, { callee }: Call) => {
  if (callee.type === "Identifier" && callee.name === "require") {
    const innermost = context.sourceCode.getScope(callee)
    for (let scope: typeof innermost | null = innermost; scope !== null; scope = scope.upper) {
      const binding = scope.set.get(callee.name)
      if (binding !== undefined) return binding.defs.length === 0
    }
    return true
  }
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "MetaProperty" &&
    callee.object.meta.name === "import" &&
    callee.object.property.name === "meta" &&
    (callee.computed
      ? callee.property.type === "Literal" && callee.property.value === "resolve"
      : callee.property.type === "Identifier" && callee.property.name === "resolve")
  )
}

type ImportSource = { type: string; value?: unknown; range: [number, number] }

const importChecks = (context: Context, forbidden: (source: string) => boolean) => {
  const check = (node: Omit<ImportSource, "type">) => {
    if (typeof node.value === "string" && forbidden(node.value)) {
      context.report({
        node,
        message: "Keep imports inside the workspace. Plugins are isolated (ADR 0034).",
      })
    }
  }
  const checkDynamic = (node: { range: [number, number] }, source: ImportSource | undefined) => {
    if (source?.type === "Literal") check(source)
    else {
      context.report({
        node,
        message: "Use a literal import so the target workspace can be verified.",
      })
    }
  }
  return { check, checkDynamic }
}

const isolation: Rule = {
  create(context) {
    const forbidden = importPolicy(context.filename)
    if (forbidden === undefined) return {}
    const { check, checkDynamic } = importChecks(context, forbidden)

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
        checkDynamic(node, node.source)
      },
      CallExpression(node) {
        if (isModuleCall(context, node)) checkDynamic(node, node.arguments[0])
      },
    }
  },
}

export default { meta: { name: "workspace" }, rules: { isolation } }
