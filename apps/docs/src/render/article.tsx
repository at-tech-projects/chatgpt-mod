import type { ReactNode } from "react"

import { markdown, type Page } from "../content/pages.ts"
import { Diagram } from "./diagram.tsx"
import { Icon } from "./graphics.tsx"

const codeText = (part: unknown) => (typeof part === "string" ? part : "")
const color = (code: string) =>
  code
    .split(
      /("[^\n"]*"|'[^\n']*'|\/\/[^\n]*|\b(?:export|const|return|function|import|from|true|false|yield|type|async|await)\b|\b[A-Z]\w*)/gu,
    )
    .map((token, i) => {
      if (i % 2 === 0) return token
      const style = /^['"]/u.test(token) ? "string" : /^[A-Z]/u.test(token) ? "type" : "keyword"
      return (
        <span className={style} key={i}>
          {token}
        </span>
      )
    })

export const Code = ({ language, children }: { language: string; children: ReactNode }) => (
  <div className="sample">
    <div>
      <span>{language || "Exemple"}</span>
      <button type="button" className="copy" aria-label="Copier le code">
        <Icon name="copy" />
        <span aria-live="polite">Copier</span>
      </button>
    </div>
    <pre tabIndex={0}>
      <code>{typeof children === "string" ? color(children) : children}</code>
    </pre>
  </div>
)

const body = (page: Page) => {
  const heading =
    (Tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") =>
    ({ id, children }: Bun.markdown.HeadingProps) => {
      const anchor = page.headings.get(id ?? "")?.id
      return <Tag id={anchor}>{children}</Tag>
    }
  return Bun.markdown.react(
    page.text,
    {
      h1: heading("h1"),
      h2: heading("h2"),
      h3: heading("h3"),
      h4: heading("h4"),
      h5: heading("h5"),
      h6: heading("h6"),
      a: ({ children, href }) => <a href={page.links.get(href)}>{children}</a>,
      img: ({ src, alt }) => {
        const url = page.links.get(src)
        return url?.startsWith("/") === true ? (
          <a href={url}>
            <img src={url} alt={alt ?? "Illustration"} loading="lazy" />
          </a>
        ) : (
          <span>{alt}</span>
        )
      },
      pre: ({ language, children }) => {
        const source = children.map(codeText).join("")
        const code = <Code language={language ?? ""}>{source}</Code>
        return language === "mermaid" ? <Diagram source={source}>{code}</Diagram> : code
      },
      table: ({ children }) => (
        <div className="table-scroll" tabIndex={0}>
          <table>{children}</table>
        </div>
      ),
    },
    markdown,
  )
}
export const Article = ({ page }: { page: Page }) => {
  return (
    <>
      <div className="byline">
        <span>{page.plugin ?? page.section}</span>
        <a href={`/${page.published}`}>
          <Icon name="file" />
          Markdown
        </a>
      </div>
      <article>
        {![...page.headings.values()].some((h) => h.level === 1) && <h1>{page.title}</h1>}
        {body(page)}
      </article>
    </>
  )
}
