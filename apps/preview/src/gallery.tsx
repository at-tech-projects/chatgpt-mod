import { Tabs } from "@chatgpt-mod/ui"

import { ButtonsGallery } from "./tabs/buttons.tsx"
import { FidelityGallery } from "./tabs/fidelity.tsx"
import { FormsGallery } from "./tabs/forms.tsx"
import { IconsGallery } from "./tabs/icons.tsx"
import { ListsGallery } from "./tabs/lists.tsx"
import { OverlaysGallery } from "./tabs/overlays.tsx"
import { TokensGallery } from "./tabs/tokens.tsx"

const GALLERY_TABS = [
  { value: "tokens", label: "Jetons", content: <TokensGallery /> },
  { value: "icons", label: "Icônes", content: <IconsGallery /> },
  { value: "buttons", label: "Boutons", content: <ButtonsGallery /> },
  { value: "forms", label: "Champs", content: <FormsGallery /> },
  { value: "overlays", label: "Calques", content: <OverlaysGallery /> },
  { value: "lists", label: "Listes", content: <ListsGallery /> },
  { value: "fidelity", label: "Fidélité", content: <FidelityGallery /> },
] as const

export type GalleryTab = (typeof GALLERY_TABS)[number]["value"]

/** Tab ids, in order (the visual suite captures each of them). */
export const GALLERY_TAB_IDS: ReadonlyArray<GalleryTab> = GALLERY_TABS.map((tab) => tab.value)

/** The design system: tokens, icons and every component with its variants and states. */
export const Gallery = ({ initialTab = "tokens" }: { readonly initialTab?: GalleryTab }) => (
  <Tabs label="Design system" defaultValue={initialTab} items={GALLERY_TABS} />
)
