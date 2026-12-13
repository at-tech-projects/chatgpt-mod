import type { RuleTester } from "oxlint/plugins-dev"

type Rule = Parameters<RuleTester["run"]>[1]

// Use the checked-in config as the root, including when Oxlint runs from a subdirectory.
const root = new URL(".", import.meta.url)
const normalize = (path: string) => path.replaceAll("\\", "/")
const owner = (path: string) =>
  /^(?:plugins\/examples|plugins|packages|apps)\/[^/]+\//u.exec(path)?.[0]

const pluginImports = new Set(["@chatgpt-mod/sdk", "@chatgpt-mod/ui", "effect", "react"])

const importPolicy = (input: string) => {
  const filename = normalize(input)
  const file = new URL(/^[a-z]:\//iu.test(filename) ? "/" + filename : filename, root)
  const workspace = owner(file.pathname.slice(root.pathname.length))
  if (workspace === undefined) return
  const directory = new URL(workspace, root)
  const pluginSource =
    (workspace.startsWith("plugins/") || workspace === "apps/preview/") &&
    file.href.startsWith(directory.href + "src/")
  const shared = ["apps/patcher/", "packages/loader/", "packages/shared/"].includes(workspace)

  return (source: string) => {
    const path = normalize(source)
    if (/(?:^|\/|npm:)@chatgpt-mod\/plugin-/iu.test(path)) return true
    if (!shared && /(?:^|\/|npm:)@chatgpt-mod\/shared\b/iu.test(path)) return true
    if (path.startsWith("plugins/")) return true
    if (!/^(?:\.{1,2}\/|\/|file:|[a-z]:\/)/iu.test(path))
      return pluginSource && !pluginImports.has(path)
    return !URL.canParse(path, file) || !new URL(path, file).href.startsWith(directory.href)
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
        check(node.source)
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
