import {
  Badge,
  Button,
  Card,
  IconButton,
  INTENT_COLORS,
  Kbd,
  ListRow,
  SectionHeader,
  SettingsRow,
  SettingsSection,
  Spinner,
  Switch,
} from "@chatgpt-mod/ui"
import { useState } from "react"

import { Row, Section } from "../layout.tsx"

const SidebarDemo = () => {
  const [open, setOpen] = useState(true)
  const [current, setCurrent] = useState("tokens")
  return (
    <div style={{ display: "grid", gap: 1, width: 300 }}>
      <SectionHeader
        title="Projets"
        expanded={open}
        onExpandedChange={setOpen}
        controls="preview-projects"
        actions={<IconButton icon="plus" label="Nouveau projet" size="2xs" />}
      />
      <div id="preview-projects" hidden={!open} style={{ display: open ? "grid" : "none", gap: 1 }}>
        {(["tokens", "icons", "components"] as const).map((id) => (
          <ListRow
            key={id}
            icon="folder"
            label={id}
            meta={id === "icons" ? "57" : undefined}
            selected={current === id}
            onClick={() => {
              setCurrent(id)
            }}
            revealActions
            actions={
              <IconButton icon="more" label={`Options de ${id}`} size="2xs" tooltip={false} />
            }
          />
        ))}
        <ListRow
          icon="chat"
          label="Ligne compacte non interactive"
          density="compact"
          description="avec description"
        />
      </div>
    </div>
  )
}

/** Lists, Settings rows, cards and small display components. */
const ListsPart1 = () => (
  <Section
    title="Lignes de liste et en-têtes de section"
    description="Comme la barre latérale de Codex."
  >
    <SidebarDemo />
  </Section>
)

const ListsPart2 = () => (
  <Section title="Paramètres">
    <SettingsSection title="Général" description="Lignes libellé + description + contrôle.">
      <SettingsRow
        label="Affichage complet par défaut"
        description="Ouvrir les onglets de contenu en vue complète dans les nouveaux chats"
        control={(ids) => (
          <Switch aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} />
        )}
      />
      <SettingsRow
        label="Dossier des chats"
        description="Où stocker les fichiers des nouveaux chats"
        control={<Button>Modifier</Button>}
      />
    </SettingsSection>
  </Section>
)

const ListsPart3 = () => (
  <Section title="Cartes">
    <Card
      title="Aperçu web"
      description="Site web"
      actions={<Button trailingIcon="chevron-down">Ouvrir</Button>}
    >
      Contenu de la carte.
    </Card>
  </Section>
)

const ListsPart4 = () => (
  <Section title="Badges, touches et activité">
    <Row gap={6}>
      {INTENT_COLORS.map((color) => (
        <Badge key={color} color={color}>
          {color}
        </Badge>
      ))}
    </Row>
    <Row gap={6}>
      <Badge variant="solid" color="primary">
        Pro
      </Badge>
      <Badge variant="outline" color="info" icon="info">
        Bêta
      </Badge>
      <Badge pill size="sm" color="danger">
        3
      </Badge>
      <Badge size="lg" color="success" icon="success">
        Actif
      </Badge>
    </Row>
    <Row gap={12}>
      <Kbd keys="mod+shift+f" />
      <Kbd keys="mod+," />
      <Kbd keys="escape" />
      <Spinner />
      <Spinner size={24} label="Chargement" />
    </Row>
  </Section>
)

export const ListsGallery = () => (
  <>
    <ListsPart1 />
    <ListsPart2 />
    <ListsPart3 />
    <ListsPart4 />
  </>
)
