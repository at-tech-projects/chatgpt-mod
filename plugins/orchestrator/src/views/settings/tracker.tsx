import { TrackerSource, useReadable } from "@chatgpt-mod/sdk"
import {
  Button,
  cssVar,
  IconButton,
  SegmentedControl,
  Select,
  type SelectOption,
  SettingsRow,
  SettingsSection,
  TextField,
} from "@chatgpt-mod/ui"
import { Schema } from "effect"
import { useState } from "react"

import { SpecialistCount } from "../../batch/workflow.ts"
import { type BoardProps, type PanelProps, sourceKey } from "../model.ts"
import { ErrorMessage, line, muted, stack, surface } from "../presentation.tsx"
import {
  CoordinationModel,
  type CoordinationProps,
  useCoordinationModels,
} from "./coordination.tsx"
import { Policies, usePolicies } from "./policies.tsx"

type Kind = TrackerSource["kind"]

const sources: ReadonlyArray<SelectOption<Kind> & { readonly description: string }> = [
  {
    value: "sqlite",
    label: "SQLite local",
    description: "Les tickets restent sur cet ordinateur.",
  },
  {
    value: "markdown",
    label: "Markdown",
    description: "Un fichier par ticket dans un dossier local.",
  },
  { value: "github", label: "GitHub Issues", description: "Suivre les tickets d’un dépôt GitHub." },
]
const validSource = Schema.is(TrackerSource)

interface SourceProps {
  readonly kind: Kind
  readonly choose: (kind: Kind) => void
  readonly repo: string
  readonly setRepo: (repo: string) => void
  readonly valid: boolean
  readonly disabled: boolean
}

const Source = ({ kind, choose, repo, setRepo, valid, disabled }: SourceProps) => (
  <SettingsSection
    title="Tickets"
    description="Le journal des agents et les validations restent sur cet ordinateur."
  >
    <SettingsRow
      label="Source"
      description={sources.find((source) => source.value === kind)?.description}
      control={
        <Select
          label="Source des tickets"
          value={kind}
          onChange={choose}
          options={sources}
          disabled={disabled}
        />
      }
    />
    {kind === "github" && (
      <SettingsRow
        label="Dépôt"
        description="Au format propriétaire/dépôt."
        control={
          <TextField
            aria-label="Dépôt GitHub"
            size="sm"
            placeholder="propriétaire/dépôt"
            disabled={disabled}
            value={repo}
            onChange={setRepo}
            maxLength={140}
            error={valid || repo === "" ? undefined : "Utilisez le format propriétaire/dépôt."}
          />
        }
      />
    )}
  </SettingsSection>
)

interface CountProps {
  readonly value: number
  readonly change: (amount: number) => void
  readonly disabled: boolean
}

const Framing = ({ value, change, disabled }: CountProps) => (
  <SegmentedControl
    label="Spécialistes du cadrage"
    value={String(value)}
    onChange={(option) => {
      change(Number(option))
    }}
    options={SpecialistCount.literals.map((count) => ({
      value: String(count),
      label: count === 0 ? "Simple" : count,
      "aria-label": count === 0 ? "Simple" : `${count} spécialistes`,
      disabled,
    }))}
  />
)

const framing = (value: number) =>
  value === 0
    ? "Un seul agent prépare la spécification des nouveaux tickets."
    : `${value} spécialistes analysent chaque nouveau ticket en parallèle, selon les places libres. Un autre agent rédige la synthèse.`

/** Same track as the segmented control next to it, so the two rows line up. */
const Stepper = ({ value, change, disabled }: CountProps) => (
  <div
    role="group"
    aria-label="Tâches simultanées"
    style={{
      ...line,
      flexWrap: "nowrap",
      gap: 2,
      padding: 2,
      borderRadius: cssVar("control-radius-lg"),
      background: cssVar("segmented-bg"),
    }}
  >
    <IconButton
      icon="minus"
      label="Réduire le nombre de tâches"
      disabled={disabled || value <= 1}
      onClick={() => {
        change(value - 1)
      }}
    />
    <output style={{ minWidth: 24, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
      {value}
    </output>
    <IconButton
      icon="plus"
      label="Augmenter le nombre de tâches"
      disabled={disabled || value >= 12}
      onClick={() => {
        change(value + 1)
      }}
    />
  </div>
)

interface AgentsProps {
  readonly count: CountProps
  readonly budget: CountProps
  readonly coordination: CoordinationProps
}

const Agents = ({ count, budget, coordination }: AgentsProps) => (
  <SettingsSection title="Agents">
    <SettingsRow
      label="Spécialistes du cadrage"
      description={framing(count.value)}
      control={<Framing {...count} />}
    />
    <SettingsRow
      label="Tâches simultanées"
      description="Le parent doit être protégé pour déléguer."
      control={<Stepper {...budget} />}
    />
    <CoordinationModel {...coordination} />
  </SettingsSection>
)

interface ActionsProps {
  readonly busy: boolean
  readonly changed: boolean
  readonly valid: boolean
  readonly reset: () => void
  readonly save: () => void
}

const Actions = ({ busy, changed, valid, reset, save }: ActionsProps) => (
  <div style={{ ...line, justifyContent: "flex-end" }}>
    {changed && (
      <span role="status" style={{ marginInlineEnd: "auto", color: muted }}>
        Modifications non enregistrées
      </span>
    )}
    <Button variant="outline" disabled={busy || !changed} onClick={reset}>
      Annuler
    </Button>
    <Button color="primary" variant="solid" disabled={busy || !changed || !valid} onClick={save}>
      Enregistrer
    </Button>
  </div>
)

const Settings = ({ board, view, reset }: PanelProps & { readonly reset: () => void }) => {
  const { source, concurrency, specialists = 0, busy } = view
  const initialRepo = source.kind === "github" ? source.repo : ""
  const [kind, choose] = useState(source.kind)
  const [repo, setRepo] = useState(initialRepo)
  const [value, change] = useState(concurrency)
  const [count, setCount] = useState(specialists)
  const policies = usePolicies(view)
  const models = useCoordinationModels(board)
  const { coordination, setCoordination, changed: policiesChanged } = policies
  const next: TrackerSource = kind === "github" ? { kind, repo: repo.trim() } : { kind }
  const valid = validSource(next)
  const changed =
    policiesChanged ||
    count !== specialists ||
    value !== concurrency ||
    kind !== source.kind ||
    (kind === "github" && repo.trim() !== initialRepo)
  const save = () => {
    if (policiesChanged) board.configure(next, value, count, policies.value)
    else if (count === 0 && specialists === 0) board.configure(next, value)
    else board.configure(next, value, count)
  }
  return (
    <div style={{ ...surface, ...stack, gap: 32 }}>
      <Source {...{ kind, choose, repo, setRepo, valid }} disabled={busy} />
      <Agents
        count={{ value: count, change: setCount, disabled: busy }}
        budget={{ value, change, disabled: busy }}
        coordination={{ value: coordination, change: setCoordination, models, disabled: busy }}
      />
      <Policies {...policies} disabled={busy} />
      <ErrorMessage error={view.error} />
      <Actions busy={busy} changed={changed} valid={valid} reset={reset} save={save} />
    </div>
  )
}

export const TrackerSettings = ({ board }: BoardProps) => {
  const view = useReadable(board.view)
  const [reset, setReset] = useState(0)
  return (
    <Settings
      key={[
        sourceKey(view),
        view.concurrency,
        view.specialists ?? 0,
        view.approval,
        view.compaction,
        view.coordination,
        reset,
      ].join("/")}
      board={board}
      view={view}
      reset={() => {
        setReset(reset + 1)
      }}
    />
  )
}
