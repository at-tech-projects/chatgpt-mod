import { useReadable } from "@chatgpt-mod/sdk"
import { Button } from "@chatgpt-mod/ui"

import type { BoardProps } from "./model.ts"

export { Inspector } from "./inspector.tsx"
export { NewChatSwitch } from "./new-chat.tsx"
export { Overview } from "./overview.tsx"
export { TrackerSettings } from "./settings.tsx"

export const Summary = ({ board, onOpen }: BoardProps & { readonly onOpen: () => void }) => {
  const { progress } = useReadable(board.view)
  const waiting = progress.filter(({ state }) => state === "waiting").length
  const running = progress.filter(({ state }) => state === "active").length
  const label =
    waiting > 0
      ? String(waiting) + " à valider"
      : running > 0
        ? String(running) + " en cours"
        : "Suivi"
  return (
    <Button size="xs" variant="ghost" icon="sidebar" onClick={onOpen}>
      {label}
    </Button>
  )
}
