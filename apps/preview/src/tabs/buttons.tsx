import {
  Button,
  type ButtonSize,
  IconButton,
  INTENT_COLORS,
  type IntentVariant,
} from "@chatgpt-mod/ui"

import { Row, RowLabel, Section } from "../layout.tsx"

const VARIANTS: ReadonlyArray<IntentVariant> = ["solid", "soft", "outline", "ghost"]
const SIZES: ReadonlyArray<ButtonSize> = ["3xs", "2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl"]

/** Buttons: every color × variant, the size scale, icons and states. */
const ButtonsPart1 = () => (
  <Section
    title="Couleurs × variantes"
    description="color et variant, comme data-color / data-variant dans Codex."
  >
    {VARIANTS.map((variant) => (
      <Row key={variant} gap={6}>
        <RowLabel>{variant}</RowLabel>
        {INTENT_COLORS.map((color) => (
          <Button key={color} color={color} variant={variant}>
            {color}
          </Button>
        ))}
      </Row>
    ))}
  </Section>
)

const ButtonsPart2 = () => (
  <Section title="Tailles" description="De 3xs (20 px) à 3xl (44 px) ; md (28 px) par défaut.">
    <Row gap={6}>
      {SIZES.map((size) => (
        <Button key={size} size={size} icon="plus">
          {size}
        </Button>
      ))}
    </Row>
    <Row gap={6}>
      {SIZES.map((size) => (
        <IconButton
          key={size}
          size={size}
          icon="settings"
          label={`Réglages ${size}`}
          variant="soft"
        />
      ))}
    </Row>
  </Section>
)

const ButtonsPart3 = () => (
  <Section title="Icônes et formes">
    <Row gap={6}>
      <Button icon="compose">Nouveau chat</Button>
      <Button trailingIcon="chevron-down">Ouvrir</Button>
      <Button pill color="primary" variant="solid">
        Pilule
      </Button>
      <Button pill variant="outline" icon="external">
        Lien
      </Button>
      <IconButton icon="sidebar" label="Masquer la barre latérale" shortcut="mod+b" />
      <IconButton icon="search" label="Rechercher" shortcut="mod+k" />
      <IconButton icon="more" label="Plus d’options" />
    </Row>
  </Section>
)

const ButtonsPart4 = () => (
  <Section
    title="États"
    description="Survol, appui et focus clavier sont visibles en interagissant."
  >
    <Row gap={6}>
      <Button color="primary" variant="solid" disabled>
        Désactivé
      </Button>
      <Button variant="outline" disabled>
        Désactivé
      </Button>
      <Button variant="ghost" disabled>
        Désactivé
      </Button>
      <Button color="primary" variant="solid" loading>
        Chargement
      </Button>
      <Button variant="ghost" selected icon="home">
        Sélectionné
      </Button>
      <IconButton icon="star" label="Favori" selected />
    </Row>
  </Section>
)

export const ButtonsGallery = () => (
  <>
    <ButtonsPart1 />
    <ButtonsPart2 />
    <ButtonsPart3 />
    <ButtonsPart4 />
  </>
)
