import {
  Button,
  Icon,
  ListRow,
  Menu,
  MenuItem,
  MenuSeparator,
  SectionHeader,
  Select,
  SettingsRow,
  SettingsSection,
  Switch,
} from "@chatgpt-mod/ui"

import { Row, Section } from "../layout.tsx"

const noop = () => {
  // demo action
}

const OPENERS = [
  { value: "zed", label: "Zed" },
  { value: "code", label: "VS Code" },
] as const
const SHELLS = [
  { value: "pwsh", label: "PowerShell" },
  { value: "cmd", label: "Invite de commandes" },
] as const
const LANGUAGES = [
  { value: "auto", label: "Détection automatique" },
  { value: "fr", label: "Français" },
] as const
const CLOSE = [
  { value: "close", label: "Raccourci « Fermer » uniquement" },
  { value: "always", label: "Toujours" },
] as const

/** The "Général" section of Codex Settings rebuilt with the kit, for side-by-side captures. */
const SettingsReplica = () => (
  <SettingsSection title="Général">
    <SettingsRow
      label="Dossier des chats hors projets"
      description="Choisissez où stocker les fichiers des nouveaux chats créés hors des projets"
      control={<Button>Modifier</Button>}
    />
    <SettingsRow
      label="Logiciel d’ouverture des fichiers par défaut"
      description="Choisissez le logiciel dans lequel les fichiers et dossiers sont ouverts par défaut"
      control={<Select label="Logiciel d’ouverture" defaultValue="zed" options={OPENERS} />}
    />
    <SettingsRow
      label="Shell dans le terminal intégré"
      description="Choisissez quel shell s’ouvre dans le terminal intégré."
      control={<Select label="Shell" defaultValue="pwsh" options={SHELLS} />}
    />
    <SettingsRow
      label="Langue de l’application"
      description="Choisissez la langue des menus et des commandes"
      control={<Select label="Langue" defaultValue="auto" options={LANGUAGES} />}
    />
    <SettingsRow
      label="Confirmation avant la fermeture d’une fenêtre"
      description="Affichez un avertissement si le raccourci de fermeture d’onglet entraîne la fermeture de la fenêtre"
      control={<Select label="Confirmation" defaultValue="close" options={CLOSE} />}
    />
    <SettingsRow
      label="Affichage complet par défaut"
      description="Ouvrir les onglets de contenu en vue complète dans les nouveaux chats"
      control={(ids) => (
        <Switch aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} />
      )}
    />
  </SettingsSection>
)

/** The account menu of the Codex sidebar rebuilt with the kit. */
const MenuReplica = () => (
  <Menu trigger={<Button>Menu du compte</Button>} label="Compte" placement="top-start">
    <MenuItem icon="user">Profil</MenuItem>
    <MenuItem icon="settings" shortcut="mod+,">
      Paramètres
    </MenuItem>
    <MenuItem icon="palette">Personnalisation</MenuItem>
    <MenuSeparator />
    <MenuItem icon="info">Aide</MenuItem>
  </Menu>
)

/** Sidebar navigation rebuilt with the kit. */
const SidebarReplica = () => (
  <div style={{ display: "grid", gap: 1, width: 380 }}>
    <ListRow icon="compose" label="Nouveau chat" onClick={noop} />
    <ListRow icon="sparkles" label="Jarvis" onClick={noop} />
    <SectionHeader title="Projets" />
    <ListRow icon="folder" label="opencodex" onClick={noop} />
    <ListRow
      label="Je voudrais qu’on fasse un check global de la landing"
      selected
      onClick={noop}
    />
  </div>
)

/** Rebuilt Codex scenes used for the fidelity captures (docs/assets/ui-kit). */
export const FidelityGallery = () => (
  <>
    <Section
      title="Paramètres › Général"
      description="À comparer avec la page Paramètres de Codex."
    >
      <SettingsReplica />
    </Section>
    <Section title="Menu du compte">
      <Row>
        <MenuReplica />
      </Row>
    </Section>
    <Section title="Barre latérale">
      <SidebarReplica />
    </Section>
    <p style={{ margin: 0, display: "flex", gap: 6, alignItems: "center" }}>
      <Icon name="info" /> Les icônes du kit sont dessinées pour le kit ; celles de Codex ne sont
      pas réutilisées.
    </p>
  </>
)
