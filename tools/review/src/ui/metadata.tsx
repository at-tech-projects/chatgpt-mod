import { CodeXml } from "lucide-react"

import type { Shot } from "../model.ts"

export const Metadata = ({ shot: s }: { shot: Shot }) => {
  const fields: [string, string][] = [
    ["Rendu", s.isolated ? "Composant React seul" : "Vue en contexte"],
    ["Composant React", s.component],
    ["Source", s.source],
    ["Test Playwright", s.file],
    ["Localisateur", s.target],
    ["Scène de départ", s.scene],
    ["Styles calculés du repère", s.appearance],
    ["Accessibilité · Arbre ARIA", s.aria],
  ]
  return (
    <details className="metadata">
      <summary>
        <CodeXml />
        Fiche technique
      </summary>
      <dl>
        {fields.map(
          ([title, value]) =>
            value && (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
    </details>
  )
}
