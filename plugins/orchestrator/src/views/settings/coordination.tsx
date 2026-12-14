import { Select, type SelectOption, SettingsRow } from "@chatgpt-mod/ui"
import { Effect } from "effect"
import { useEffect, useState } from "react"

import type { Board } from "../../tracking/board.ts"

const automatic = "auto"
const prefix = "model:"

/** Visible coordination models of this window, empty while unknown or unsupported. */
export const useCoordinationModels = ({ coordinationModels }: Board) => {
  const [models, setModels] = useState<readonly string[]>([])
  useEffect(() => {
    const controller = new AbortController()
    const list = coordinationModels ?? Effect.succeed([])
    Effect.runFork(list.pipe(Effect.map(setModels), Effect.ignore), { signal: controller.signal })
    return () => {
      controller.abort()
    }
  }, [coordinationModels])
  return models
}

export interface CoordinationProps {
  readonly value: string | null
  readonly change: (value: string | null) => void
  readonly models: readonly string[]
  readonly disabled: boolean
}

const describe = (value: string | null, models: readonly string[]) => {
  if (value === null)
    return "Le mod choisit un modèle compatible. Si le fournisseur refuse la demande d’agent avant toute réponse, il essaie une fois le modèle suivant et le garde pour la session."
  if (!models.includes(value))
    return "Ce modèle n’est plus proposé. Les demandes d’agent échoueront jusqu’à un autre choix."
  return "Toutes les demandes d’agent du projet utilisent ce modèle, sans autre essai."
}

export const CoordinationModel = ({ value, change, models, disabled }: CoordinationProps) => {
  const known = value === null || models.includes(value) ? models : [...models, value]
  const options: SelectOption<string>[] = [
    { value: automatic, label: "Automatique" },
    ...known.map((model) => ({ value: prefix + model, label: model })),
  ]
  return (
    <SettingsRow
      label="Modèle de coordination"
      description={describe(value, models)}
      control={
        <Select
          label="Modèle de coordination"
          value={value === null ? automatic : prefix + value}
          options={options}
          disabled={disabled}
          onChange={(choice) => {
            change(choice.startsWith(prefix) ? choice.slice(prefix.length) : null)
          }}
        />
      }
    />
  )
}
