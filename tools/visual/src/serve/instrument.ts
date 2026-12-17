import type { BunPlugin } from "bun"

// Instrument one declaration exclusively in the in-memory component test bundle.
export const instrument = (entry: string, target: string): BunPlugin => ({
  name: "component-review",
  setup(build) {
    const normalized = entry.replaceAll("\\", "/")
    const root = normalized.slice(0, normalized.lastIndexOf("/test/")) + "/src/"
    build.onLoad({ filter: /\.tsx$/u }, async ({ path }) => {
      const file = path.replaceAll("\\", "/")
      if (!file.startsWith(root)) return
      const relative = file.slice(root.length)
      const module = relative.replace(/^views\//u, "").replace(/\.tsx$/u, "")
      const [folder, name] = target.split(":")
      if (module !== folder || name === undefined || !/^[A-Z]\w*$/u.test(name)) return
      const text = await Bun.file(path).text()
      const declaration = new RegExp(
        "^(export )?(const " + name + " = |function " + name + "\\()",
        "mu",
      )
      if (!declaration.test(text)) return
      const source = root.slice(root.lastIndexOf("/plugins/") + 1) + relative
      const header =
        "import {useProbe as __useProbe} from " +
        JSON.stringify(import.meta.dir + "/probe.tsx") +
        "\n"
      const original = "__original" + name
      const call = `__useProbe(${JSON.stringify(name)}, ${JSON.stringify(source)}, ${original}, props)`
      const contents =
        header +
        text.replace(declaration, (_match, exp: string | undefined, signature: string) => {
          // Keep declarations hoisted for modules registering the component before its definition.
          const wrapper = signature.startsWith("function")
            ? `function ${name}(props) { return ${call} }`
            : `const ${name} = (props) => ${call}`
          return (exp ?? "") + wrapper + "\n" + signature.replace(name, original)
        })
      return { contents, loader: "tsx" }
    })
  },
})
