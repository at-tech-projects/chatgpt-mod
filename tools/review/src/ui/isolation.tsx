import { Component } from "lucide-react"

export const Mode = ({
  isolated,
  disabled,
  change,
}: {
  isolated: boolean
  disabled: boolean
  change: () => void
}) => (
  <button
    className="isolate"
    aria-pressed={isolated}
    disabled={disabled}
    onClick={change}
    title={
      disabled
        ? "Aucun rendu isolé disponible"
        : isolated
          ? "Revenir au contexte"
          : "Afficher le composant remonté seul"
    }
  >
    <Component />
    Composant seul
  </button>
)
