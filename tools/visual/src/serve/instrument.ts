import type { BunPlugin } from "bun"

// Instrument one declaration exclusively in the in-memory component test bundle.
export const instrument = (plugin: string, target: string): BunPlugin => ({
  name: "component-review",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/u }, async ({ path }) => {
      const relative = path.replaceAll("\\", "/").split("/plugins/" + plugin + "/src/")[1]
      if (relative === undefined) return
      const module = relative.replace(/^views\//u, "").replace(/\.tsx$/u, "")
      const [folder, name] = target.split(":")
      if (module !== folder || name === undefined || !/^[A-Z]\w*$/u.test(name)) return
      const text = await Bun.file(path).text()
      const declaration = new RegExp(
        "^(export )?(const " + name + " = |function " + name + "\\()",
        "mu",
      )
      if (!declaration.test(text)) return
      const source = "plugins/" + plugin + "/src/" + relative
      const header =
        "import {probe as __probe} from " + JSON.stringify(import.meta.dir + "/probe.tsx") + "\n"
      const contents =
        header +
        text.replace(
          declaration,
          (_match, exp: string | undefined, signature: string) =>
            (exp ?? "") +
            "const " +
            name +
            " = __probe(" +
            JSON.stringify(name) +
            "," +
            JSON.stringify(source) +
            ",()=>__original" +
            name +
            ")\n" +
            signature.replace(name, "__original" + name),
        )
      return { contents, loader: "tsx" }
    })
  },
})
