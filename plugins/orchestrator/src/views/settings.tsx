import { TrackerSource, useReadable } from "@chatgpt-mod/sdk"
import { Button, cssVar, Icon, IconButton, SegmentedControl, TextField } from "@chatgpt-mod/ui"
import { Schema } from "effect"
import { useId, useState } from "react"

import { SpecialistCount } from "../journal.ts"
import { type BoardProps, type PanelProps, sourceKey } from "./model.ts"
import {
  between,
  border,
  ErrorMessage,
  heading,
  line,
  muted,
  stack,
  surface,
} from "./presentation.tsx"

const sources = [
  ["sqlite", "SQLite local", "Les tickets restent sur cet ordinateur."],
  ["markdown", "Markdown", "Un fichier par ticket dans un dossier local."],
  ["github", "GitHub Issues", "Suivre les tickets d’un dépôt GitHub."],
] as const

const title = { ...heading, fontSize: cssVar("heading-sm") }
const hint = { color: muted, fontSize: cssVar("text-sm") }
const validSource = Schema.is(TrackerSource)

interface SourceProps {
  readonly kind: TrackerSource["kind"]
  readonly choose: (kind: TrackerSource["kind"]) => void
  readonly disabled: boolean
}

const SourceOptions = ({ kind, choose, disabled }: SourceProps) => {
  const name = useId()
  return (
    <fieldset disabled={disabled} style={{ border: 0, minWidth: 0, margin: 0, padding: 0 }}>
      <legend style={{ ...title, padding: 0, marginBottom: 4 }}>Source des tickets</legend>
      {sources.map(([value, label, detail]) => (
        <label
          key={value}
          style={{
            display: "flex",
            gap: 16,
            paddingBlock: 12,
            borderBottom: border,
            cursor: disabled ? "default" : "pointer",
          }}
        >
          <input
            type="radio"
            name={name}
            value={value}
            checked={value === kind}
            onChange={() => {
              choose(value)
            }}
            aria-label={label}
            style={{
              margin: "3px 0 0",
              width: 18,
              height: 18,
              accentColor: cssVar("text"),
              flexShrink: 0,
            }}
          />
          <span style={{ display: "grid", gap: 2 }}>
            <span style={{ fontWeight: cssVar("font-weight-medium") }}>{label}</span>
            <span style={hint}>{detail}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

interface CountProps {
  readonly value: number
  readonly change: (amount: number) => void
  readonly disabled: boolean
}

const Framing = ({ value, change, disabled }: CountProps) => (
  <section style={{ ...stack, gap: 6 }}>
    <div style={between}>
      <h3 style={title}>Spécialistes du cadrage</h3>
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
    </div>
    <div style={hint}>
      {value === 0
        ? "Un seul agent prépare la spécification des nouveaux tickets."
        : `Pour les nouveaux tickets, ${value} spécialistes travaillent en parallèle selon les places disponibles. Un autre agent rédige la synthèse.`}
    </div>
  </section>
)

const amount = {
  minWidth: 40,
  textAlign: "center",
  borderInline: border,
  fontVariantNumeric: "tabular-nums",
} as const

const Budget = ({ value, change, disabled }: CountProps) => (
  <section style={{ ...stack, gap: 10 }}>
    <h3 style={title}>Exécution</h3>
    <div style={{ ...between, borderBottom: border, paddingBlock: "4px 12px" }}>
      Tâches simultanées
      <div
        role="group"
        aria-label="Tâches simultanées"
        style={{
          ...line,
          gap: 0,
          border,
          borderRadius: cssVar("radius-md"),
          background: cssVar("fill-soft"),
        }}
      >
        <IconButton
          icon="minus"
          label="Réduire le nombre de tâches"
          disabled={disabled || value <= 1}
          onClick={() => {
            change(value - 1)
          }}
          pill={false}
        />
        <output style={amount}>{value}</output>
        <IconButton
          icon="plus"
          label="Augmenter le nombre de tâches"
          disabled={disabled || value >= 12}
          onClick={() => {
            change(value + 1)
          }}
          pill={false}
        />
      </div>
    </div>
    <div style={{ ...line, ...hint }}>
      <Icon name="lock" size={16} />
      <span style={{ flex: 1 }}>Le parent doit être protégé pour déléguer.</span>
    </div>
  </section>
)

interface ActionsProps {
  readonly disabled: boolean
  readonly valid: boolean
  readonly reset: () => void
  readonly save: () => void
}

const Actions = ({ disabled, valid, reset, save }: ActionsProps) => (
  <div style={{ ...line, justifyContent: "flex-end" }}>
    <Button size="lg" variant="outline" disabled={disabled} onClick={reset}>
      Annuler
    </Button>
    <Button size="lg" color="primary" variant="solid" disabled={disabled || !valid} onClick={save}>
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
  const next: TrackerSource = kind === "github" ? { kind, repo: repo.trim() } : { kind }
  const valid = validSource(next)
  const changed =
    count !== specialists ||
    value !== concurrency ||
    kind !== source.kind ||
    (kind === "github" && repo.trim() !== initialRepo)
  const save = () => {
    if (count === 0 && specialists === 0) board.configure(next, value)
    else board.configure(next, value, count)
  }
  return (
    <div style={{ ...surface, ...stack, fontSize: cssVar("text-base"), gap: 28, paddingBlock: 16 }}>
      <div style={stack}>
        <SourceOptions kind={kind} choose={choose} disabled={busy} />
        {kind === "github" && (
          <TextField
            label="Dépôt GitHub"
            placeholder="propriétaire/dépôt"
            disabled={busy}
            value={repo}
            onChange={setRepo}
            maxLength={140}
            error={valid || repo === "" ? undefined : "Utilisez le format propriétaire/dépôt."}
          />
        )}
        <div style={hint}>Le journal des agents et les validations restent sur cet ordinateur.</div>
      </div>
      <Framing value={count} change={setCount} disabled={busy} />
      <Budget value={value} change={change} disabled={busy} />
      <ErrorMessage error={view.error} />
      <Actions disabled={busy || !changed} valid={valid} reset={reset} save={save} />
    </div>
  )
}

export const TrackerSettings = ({ board }: BoardProps) => {
  const view = useReadable(board.view)
  const [reset, setReset] = useState(0)
  return (
    <Settings
      key={[sourceKey(view), view.concurrency, view.specialists ?? 0, reset].join("/")}
      board={board}
      view={view}
      reset={() => {
        setReset(reset + 1)
      }}
    />
  )
}
