import type { Path } from "effect"

const localLink = (path: Path.Path, page: string, files: ReadonlySet<string>, href: string) => {
  if (/^(?:https?:\/\/|mailto:|#|\?)/iu.test(href)) return true
  const target = decodeURIComponent(href.split(/[?#]/u, 1)[0] ?? "").replaceAll("\\", "/")
  if (target.startsWith("/") || target.includes(":")) return false
  const relative = path.join(path.dirname(page), target).replaceAll(path.sep, "/")
  return files.has(relative) || files.has(path.join(relative, "index.md").replaceAll(path.sep, "/"))
}

// Inspect rendered links (including references and raw HTML) without following any URL.
export const pageInfo = (
  path: Path.Path,
  page: string,
  files: ReadonlySet<string>,
  text: string,
) => {
  let title = ""
  Bun.markdown.render(text, {
    heading: (label, { level }) => {
      if (level === 1 && title === "") title = label.trim()
      return label
    },
  })
  let invalid: string | undefined
  new HTMLRewriter()
    .on("[href], [src]", {
      element(element) {
        for (const attribute of ["href", "src"]) {
          const value = element.getAttribute(attribute)
          if (value !== null && !localLink(path, page, files, value.trim())) invalid ??= value
        }
      },
    })
    .transform(Bun.markdown.html(text))
  return { title, invalid }
}
