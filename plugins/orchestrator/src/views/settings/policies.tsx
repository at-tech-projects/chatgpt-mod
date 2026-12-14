import { Select, SettingsRow, SettingsSection } from "@chatgpt-mod/ui"

import type {
  ApprovalPolicy,
  CompactionPolicy,
  ProjectPolicies,
} from "../../tracking/preferences.ts"

const approvals: Record<ApprovalPolicy, string> = {
  review: "Ouvrir la fiche de relecture avant de décider.",
  manual: "Valider vous-même la spécification depuis le suivi.",
  automatic:
    "Valider automatiquement si les conditions sont réunies. Sinon, votre décision reste nécessaire.",
}
const compactions: Record<CompactionPolicy, string> = {
  threshold:
    "Compacter au repos dès 75 % de contexte utilisé. Attendre un retour sous 55 % avant le prochain déclenchement.",
  "after-refinement": "Compacter au repos après la conversion confirmée du cadrage en tickets.",
  suggest: "Proposer le compactage dans le suivi et attendre votre accord.",
}

interface Props extends ProjectPolicies {
  readonly disabled: boolean
  readonly setApproval: (value: ApprovalPolicy) => void
  readonly setCompaction: (value: CompactionPolicy) => void
}

export const Policies = ({ approval, compaction, disabled, setApproval, setCompaction }: Props) => (
  <SettingsSection title="Décisions et contexte">
    <SettingsRow
      label="Approbation des spécifications"
      description={approvals[approval]}
      control={
        <Select<ApprovalPolicy>
          label="Approbation des spécifications"
          value={approval}
          options={[
            { value: "review", label: "Fiche de relecture" },
            { value: "manual", label: "Manuelle" },
            { value: "automatic", label: "Automatique sous conditions" },
          ]}
          disabled={disabled}
          onChange={setApproval}
        />
      }
    />
    <SettingsRow
      label="Compactage du contexte"
      description={compactions[compaction]}
      control={
        <Select<CompactionPolicy>
          label="Compactage du contexte"
          value={compaction}
          options={[
            { value: "threshold", label: "Au seuil de 75 %" },
            { value: "after-refinement", label: "Après conversion" },
            { value: "suggest", label: "Sur suggestion" },
          ]}
          disabled={disabled}
          onChange={setCompaction}
        />
      }
    />
  </SettingsSection>
)
