import { renderMermaidSVG } from "beautiful-mermaid"
import type { ReactNode } from "react"

// Emit image data only. Author-supplied labels never become elements in the page.
const render = (source: string) => {
  const svg = renderMermaidSVG(source, {
    font: "Segoe UI",
    bg: "#ffffff",
    fg: "#17191e",
    muted: "#343943",
    accent: "#155fc5",
    line: "#8491a4",
  })
    .replaceAll(/^\s*@import [^\n]+$/gmu, "")
    // Keep actor names and alternative labels clear of the following message.
    .replace(
      "</style>",
      `
      .actor[data-type="actor"] { transform: translateY(-22px) }
      .block text[text-anchor="start"] { transform: translateY(-4px) }
      </style>`,
    )
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
}

export const Diagram = ({ source, children }: { source: string; children: ReactNode }) => (
  <figure className="mermaid-figure">
    <button type="button" className="expand" aria-haspopup="dialog">
      <img src={render(source)} loading="lazy" alt="Diagramme Mermaid" />
      <span>Agrandir</span>
    </button>
    <details>
      <summary>Source Mermaid</summary>
      {children}
    </details>
  </figure>
)
