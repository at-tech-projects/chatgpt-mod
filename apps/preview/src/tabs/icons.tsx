import { cssVar, Icon, iconNames, SearchField } from "@chatgpt-mod/ui"
import { useState } from "react"

import { Caption, Grid } from "../layout.tsx"

/** The icon registry, filterable by name. */
export const IconsGallery = () => {
  const [query, setQuery] = useState("")
  const shown = iconNames.filter((name) => name.includes(query.trim().toLowerCase()))
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <SearchField value={query} onChange={setQuery} placeholder="Filtrer les icônes" />
      <Grid min={104}>
        {shown.map((name) => (
          <figure
            key={name}
            aria-label={name}
            style={{
              display: "grid",
              gap: 6,
              justifyItems: "center",
              margin: 0,
              padding: "12px 4px",
              borderRadius: cssVar("radius-lg"),
              boxShadow: `inset 0 0 0 1px ${cssVar("border-subtle")}`,
            }}
          >
            <Icon name={name} size={20} />
            <Caption>{name}</Caption>
          </figure>
        ))}
      </Grid>
    </div>
  )
}
