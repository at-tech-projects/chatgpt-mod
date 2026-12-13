import {
  Button,
  ContextMenu,
  Dialog,
  IconButton,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  Sheet,
  TextField,
  toast,
  Tooltip,
} from "@chatgpt-mod/ui"
import { useState } from "react"

import { Row, Section } from "../layout.tsx"

const noop = () => {
  // demo action
}

const MenuDemo = () => {
  const [compact, setCompact] = useState(true)
  return (
    <Menu trigger={<Button trailingIcon="chevron-down">Menu</Button>} label="Actions du projet">
      <MenuLabel>Projet</MenuLabel>
      <MenuItem icon="pencil" shortcut="mod+r">
        Renommer
      </MenuItem>
      <MenuItem icon="copy" description="Copie le chemin du dossier">
        Copier le chemin
      </MenuItem>
      <MenuItem icon="archive" disabled>
        Archiver
      </MenuItem>
      <MenuSeparator />
      <MenuItem
        checked={compact}
        keepOpen
        onSelect={() => {
          setCompact(!compact)
        }}
      >
        Affichage compact
      </MenuItem>
      <MenuItem icon="trash" tone="danger">
        Supprimer
      </MenuItem>
    </Menu>
  )
}

const DialogDemo = () => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true)
        }}
      >
        Ouvrir un dialogue
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Renommer le projet"
        description="Seul le nom affiché change ; le dossier reste le même."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setOpen(false)
              }}
            >
              Annuler
            </Button>
            <Button
              color="primary"
              variant="solid"
              onClick={() => {
                setOpen(false)
              }}
            >
              Renommer
            </Button>
          </>
        }
      >
        <TextField label="Nom" defaultValue="chatgpt-mod" />
      </Dialog>
    </>
  )
}

const SheetDemo = () => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true)
        }}
      >
        Ouvrir un panneau
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Détails"
        description="Panneau latéral modal."
      >
        Contenu du panneau.
      </Sheet>
    </>
  )
}

/** Floating layers: menus, popovers, tooltips, dialogs and toasts. */
const OverlaysPart1 = () => (
  <Section title="Menus" description="Flèches, Début/Fin, saisie de la première lettre, Échap.">
    <Row>
      <MenuDemo />
      <Menu
        trigger={<IconButton icon="more" label="Plus d’options" tooltip={false} />}
        placement="bottom-end"
      >
        <MenuItem icon="pin">Épingler</MenuItem>
        <MenuItem icon="external" shortcut="mod+shift+s">
          Partager
        </MenuItem>
      </Menu>
      <ContextMenu
        label="Menu contextuel"
        menu={
          <>
            <MenuItem icon="copy">Copier</MenuItem>
            <MenuItem icon="link">Copier le lien</MenuItem>
          </>
        }
      >
        <Button variant="outline">Clic droit ici</Button>
      </ContextMenu>
    </Row>
  </Section>
)

const OverlaysPart2 = () => (
  <Section title="Popover et infobulles">
    <Row>
      <Popover label="Filtres" trigger={<Button icon="filter">Filtres</Button>}>
        <div style={{ display: "grid", gap: 8, width: 240 }}>
          <TextField label="Contient" placeholder="mot-clé" />
          <Button color="primary" variant="solid">
            Appliquer
          </Button>
        </div>
      </Popover>
      <Tooltip content="Infobulle avec raccourci" shortcut="mod+shift+p">
        <Button>Survoler</Button>
      </Tooltip>
      <Tooltip content="Affichée en dessous" placement="bottom">
        <Button variant="ghost">En dessous</Button>
      </Tooltip>
    </Row>
  </Section>
)

const OverlaysPart3 = () => (
  <Section title="Dialogues">
    <Row>
      <DialogDemo />
      <SheetDemo />
    </Row>
  </Section>
)

const OverlaysPart4 = () => (
  <Section title="Toasts">
    <Row>
      <Button
        onClick={() => {
          toast.show({ title: "Plugin rechargé", description: "design-preview" })
        }}
      >
        Neutre
      </Button>
      <Button
        onClick={() => {
          toast.show({ title: "Enregistré", tone: "success" })
        }}
      >
        Succès
      </Button>
      <Button
        onClick={() => {
          toast.show({
            title: "Échec du chargement",
            description: "project-filter",
            tone: "danger",
            duration: 0,
          })
        }}
      >
        Erreur persistante
      </Button>
      <Button
        onClick={() => {
          toast.show({
            title: "Nouvelle version",
            tone: "info",
            action: { label: "Voir", onClick: noop },
          })
        }}
      >
        Avec action
      </Button>
    </Row>
  </Section>
)

export const OverlaysGallery = () => (
  <>
    <OverlaysPart1 />
    <OverlaysPart2 />
    <OverlaysPart3 />
    <OverlaysPart4 />
  </>
)
