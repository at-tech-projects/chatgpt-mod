import {
  Checkbox,
  SearchField,
  SegmentedControl,
  Select,
  Switch,
  Tabs,
  TextArea,
  TextField,
} from "@chatgpt-mod/ui"
import { useState } from "react"

import { Grid, Row, Section } from "./layout.tsx"

const SHELLS = [
  { value: "pwsh", label: "PowerShell" },
  { value: "cmd", label: "Invite de commandes" },
  { value: "bash", label: "Git Bash" },
  { value: "wsl", label: "WSL", description: "Sous-système Linux" },
] as const

const SearchDemo = () => {
  const [query, setQuery] = useState("")
  return <SearchField value={query} onChange={setQuery} placeholder="Filtrer projets et chats…" />
}

/** Inputs and selection controls. */
const FormsPart1 = () => (
  <Section title="Champs de texte">
    <Grid min={240} gap={16}>
      <TextField
        label="Nom du projet"
        placeholder="mon-projet"
        description="Affiché dans la barre latérale."
      />
      <TextField
        label="Dossier"
        icon="folder"
        variant="soft"
        defaultValue="C:\\Users\\arthur\\Codex"
      />
      <TextField
        label="Port"
        error="Le port doit être compris entre 1024 et 65535."
        defaultValue="80"
      />
      <TextField label="Désactivé" disabled defaultValue="lecture seule" />
      <TextArea label="Instructions" placeholder="Toujours répondre en français…" />
    </Grid>
    <SearchDemo />
  </Section>
)

const FormsPart2 = () => (
  <Section title="Listes déroulantes">
    <Row>
      <Select label="Shell" defaultValue="pwsh" options={SHELLS} />
      <Select label="Shell (fantôme)" variant="ghost" defaultValue="wsl" options={SHELLS} />
      <Select label="Sans valeur" placeholder="Choisir…" options={SHELLS} />
      <Select label="Désactivée" disabled defaultValue="cmd" options={SHELLS} />
    </Row>
  </Section>
)

const FormsPart3 = () => (
  <Section title="Interrupteurs et cases">
    <Row gap={20}>
      <Switch aria-label="Activé" defaultChecked />
      <Switch aria-label="Désactivé" />
      <Switch aria-label="Bloqué" defaultChecked disabled />
      <Switch size="sm" defaultChecked>
        Petit, avec libellé
      </Switch>
    </Row>
    <Row gap={20}>
      <Checkbox defaultChecked>Cochée</Checkbox>
      <Checkbox>Non cochée</Checkbox>
      <Checkbox indeterminate>Mixte</Checkbox>
      <Checkbox disabled>Désactivée</Checkbox>
      <Checkbox description="Envoyée aussi par e-mail">Avec description</Checkbox>
    </Row>
  </Section>
)

const FormsPart4 = () => (
  <Section title="Contrôle segmenté et onglets">
    <SegmentedControl
      label="Mode d’affichage"
      defaultValue="system"
      options={[
        { value: "light", label: "Clair", icon: "sun" },
        { value: "dark", label: "Sombre", icon: "moon" },
        { value: "system", label: "Système" },
      ]}
    />
    <Tabs
      label="Exemple d’onglets"
      items={[
        { value: "chat", label: "Chat", content: "Contenu du premier onglet." },
        { value: "diff", label: "Modifications", content: "Contenu du deuxième onglet." },
        { value: "logs", label: "Journal", content: "Contenu du troisième onglet." },
      ]}
    />
  </Section>
)

export const FormsGallery = () => (
  <>
    <FormsPart1 />
    <FormsPart2 />
    <FormsPart3 />
    <FormsPart4 />
  </>
)
