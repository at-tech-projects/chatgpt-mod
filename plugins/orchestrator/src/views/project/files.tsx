import { IconButton } from "@chatgpt-mod/ui"

import type { Links } from "../../project/catalog.ts"
import { line } from "../presentation.tsx"

export const Files = ({ links, remove }: { links: Links; remove?: (index: number) => void }) => (
  <div style={line}>
    {links.files.map((file, i) => (
      <div key={i} style={{ ...line, overflowWrap: "anywhere" }}>
        {file.data.startsWith("data:image/") && (
          <img
            src={file.data}
            alt={file.name}
            style={{ maxHeight: 96, maxWidth: 160, borderRadius: 6 }}
          />
        )}
        <a download={file.name} href={file.data}>
          {file.name}
        </a>
        {remove && (
          <IconButton
            icon="close"
            label={"Retirer " + file.name}
            onClick={() => {
              remove(i)
            }}
          />
        )}
      </div>
    ))}
  </div>
)
