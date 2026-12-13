# Spec — UI kit et preview

Paquets : `packages/ui` (public, `@chatgpt-mod/ui`), `packages/codex-adapter/src/profiles/<build>/theme.ts` (profils de thème, internes) et `apps/preview` (plugin `design-preview`). Décisions : [ADR 0006](../adr/0006-regle-d-or.md), [0007 thème](../adr/0007-theme-du-kit-ui.md), [0008 composants](../adr/0008-composants-du-kit-ui.md), [0009 React partagé](../adr/0009-react-partage-par-l-hote.md). Recherche : [docs/research/ui-kit](../research/ui-kit/README.md).

## Principe

Un plugin importe des composants de `@chatgpt-mod/ui` et les rend dans ce qu'il monte sur une ancre. Les composants lisent uniquement des variables `--cgm-*` ; l'adaptateur les fait pointer sur les variables du build Codex courant. Aucun composant ne connaît une classe, un attribut ou une structure de Codex.

```tsx
import { Anchors, definePlugin, mount, Slots } from "@chatgpt-mod/sdk"
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  SettingsRow,
  SettingsSection,
  Switch,
  toast,
} from "@chatgpt-mod/ui"
import { Schema } from "effect"

const Panel = () => (
  <SettingsSection title="Mon plugin">
    <SettingsRow
      label="Mode compact"
      description="Réduit l'espacement de la barre latérale"
      control={(ids) => (
        <Switch aria-labelledby={ids.labelId} aria-describedby={ids.descriptionId} />
      )}
    />
    <SettingsRow
      label="Exporter"
      control={
        <Menu trigger={<Button trailingIcon="chevron-down">Format</Button>}>
          <MenuItem
            icon="file"
            onSelect={() => toast.show({ title: "Export Markdown", tone: "success" })}
          >
            Markdown
          </MenuItem>
          <MenuItem icon="code" shortcut="mod+e">
            JSON
          </MenuItem>
        </Menu>
      }
    />
  </SettingsSection>
)

export const plugin = definePlugin({
  id: "my-plugin",
  inject: [Slots],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Settings.Section, Panel),
})
```

Aucune initialisation : chaque composant rend la feuille du kit, que React place une fois dans `<head>`.

## Composants

Toutes les props optionnelles acceptent `undefined` (`exactOptionalPropertyTypes`). Les composants à valeur sont contrôlés (`value` + `onChange`) ou non (`defaultValue`).

| Composant                                        | API principale                                                                                                                                                                                                                                                                   | Accessibilité et clavier                                                                                                                                                                            |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                                         | `color` (primary, secondary, danger, success, warning, info, discovery, caution ; secondary par défaut), `variant` (solid, soft par défaut, outline, ghost), `size` (3xs…3xl, md = 28 px), `pill`, `block`, `icon`, `trailingIcon`, `loading`, `selected`, + props de `<button>` | `type="button"` par défaut ; `loading` → `aria-busy`, clics ignorés                                                                                                                                 |
| `IconButton`                                     | `icon`, `label` (nom accessible), `tooltip` (true = label, texte, ou false), `shortcut` ; ghost, pill, md par défaut                                                                                                                                                             | nom par `aria-label`, infobulle au survol et au focus                                                                                                                                               |
| `Icon`, `icons`, `iconNames`                     | `name` (57 glyphes) ou glyphe `{ paths }`, `size`, `label`                                                                                                                                                                                                                       | décorative (`aria-hidden`) sans `label`, `role="img"` avec                                                                                                                                          |
| `Tooltip`                                        | `content`, `shortcut`, `placement`, un enfant déclencheur                                                                                                                                                                                                                        | `role="tooltip"`, `aria-describedby` (sauf s'il répète le nom), délai 400 ms, Échap                                                                                                                 |
| `Menu`, `MenuItem`, `MenuSeparator`, `MenuLabel` | `trigger`, `label`, `placement`, `open`/`onOpenChange` ; item : `icon`, `description`, `shortcut` (affiché), `tone="danger"`, `disabled`, `checked`, `keepOpen`, `onSelect`                                                                                                      | `aria-haspopup=menu`, ↓/↑ sur le déclencheur ouvre sur le premier/dernier item, flèches, Début/Fin, première lettre, Entrée, Échap et clic extérieur ferment, focus rendu au déclencheur, Tab ferme |
| `ContextMenu`                                    | `menu` (items), enfants ciblés, `label`                                                                                                                                                                                                                                          | clic droit au pointeur, Maj+F10 ou touche Menu au focus                                                                                                                                             |
| `Popover`                                        | `trigger`, `label`, `placement`, contenu libre                                                                                                                                                                                                                                   | panneau `role="dialog"` non modal, focus à l'ouverture, Échap                                                                                                                                       |
| `Select`                                         | `options` (`value`, `label`, `description`, `icon`, `disabled`), `value`/`defaultValue`/`onChange`, `label`, `placeholder`, `variant` (toolbar, ghost), `size`                                                                                                                   | combobox + listbox, ↓/↑ ouvrent sur l'option choisie, première lettre, Entrée choisit et referme                                                                                                    |
| `TextField`, `TextArea`                          | `label`, `description`, `error`, `value`/`onChange(text)`, `icon`, `size`, `variant` (outline, soft), `suffix` + props natives                                                                                                                                                   | label lié, `aria-describedby` vers l'aide ou l'erreur, `aria-invalid`                                                                                                                               |
| `SearchField`                                    | `value`, `onChange`, `placeholder`, `shortcut`, `label`                                                                                                                                                                                                                          | `searchbox`, raccourci qui focalise, Échap vide, bouton « Clear ». Encart de 8 px pour les en-têtes de liste                                                                                        |
| `Switch`                                         | `checked`/`defaultChecked`/`onCheckedChange`, `size` (md, sm), libellé en enfant ou `aria-label(ledby)`                                                                                                                                                                          | `role="switch"`, Espace/Entrée                                                                                                                                                                      |
| `Checkbox`                                       | idem + `indeterminate`, `description`                                                                                                                                                                                                                                            | case native, état mixte                                                                                                                                                                             |
| `SegmentedControl`                               | `options` (`value`, `label`, `icon`), `value`/`onChange`, `label`, `block`                                                                                                                                                                                                       | `radiogroup`, focus itinérant, flèches sélectionnent                                                                                                                                                |
| `Tabs`                                           | `items` (`value`, `label`, `content`), `value`/`onChange`, `label`                                                                                                                                                                                                               | `tablist`/`tab`/`tabpanel`, flèches, Début/Fin                                                                                                                                                      |
| `Dialog`, `Sheet`                                | `open`, `onOpenChange`, `title`, `description`, `footer`, `width`, `dismissible`, `modal` (true par défaut), `side` (Sheet)                                                                                                                                                      | `<dialog>` natif nommé par le titre, page inerte si modal, Échap, bouton fermer, clic sur le fond, focus rendu à l'ouvreur                                                                          |
| `Toaster`, `toast.show()`, `toast.dismiss()`     | `title`, `description`, `tone` (neutral, success, danger, warning, info), `duration` (ms, 0 = persistant), `action`                                                                                                                                                              | `role="status"` dans une région « Notifications », pause au survol                                                                                                                                  |
| `Badge`                                          | `color`, `variant` (soft, solid, outline), `size`, `pill`, `icon`                                                                                                                                                                                                                | texte                                                                                                                                                                                               |
| `Kbd`, `formatShortcut`, `shortcutKeys`          | `keys="mod+shift+f"` → Ctrl Shift F (⌘ sur macOS)                                                                                                                                                                                                                                | nom lisible sur le groupe                                                                                                                                                                           |
| `Spinner`                                        | `size`, `label`                                                                                                                                                                                                                                                                  | `role="status"` si `label`                                                                                                                                                                          |
| `ListRow`                                        | `label`, `description`, `icon`, `meta`, `actions`, `revealActions`, `selected`, `density`, `disabled`, `onClick`                                                                                                                                                                 | bouton si `onClick`, `aria-current` si sélectionnée, actions hors du bouton                                                                                                                         |
| `SectionHeader`                                  | `title`, `actions`, `expanded`/`onExpandedChange`, `controls`                                                                                                                                                                                                                    | bouton de divulgation `aria-expanded`                                                                                                                                                               |
| `SettingsSection`, `SettingsRow`                 | titre, description ; ligne : `label`, `description`, `control` (nœud ou fonction recevant `{ labelId, descriptionId }`)                                                                                                                                                          | section nommée, contrôle étiqueté par la ligne                                                                                                                                                      |
| `Card`                                           | `title`, `description`, `actions`, `variant` (elevated, flat)                                                                                                                                                                                                                    | section                                                                                                                                                                                             |
| `useShortcut`                                    | `useShortcut("mod+shift+f", handler)`                                                                                                                                                                                                                                            | écoute globale, `"mod"` = Ctrl/⌘                                                                                                                                                                    |

**Thème** : `tokens`, `tokenNames`, `TokenName`, `cssVar("surface")` → `var(--cgm-surface)` pour les styles inline d'un plugin, `tokenProperty`, `tokenDefault`, `defaultThemeCss()`, `INTENT_COLORS`, `INTENT_PARTS`, `UI_STYLESHEET`, `UiStyles`.

Retirés par rapport au squelette : `colorTokens`, `ColorToken`, l'ancien `cssVar(token, fallback)` sur les variables Codex et la prop `tone` de `Button` (remplacée par `color` + `variant`).

### Déplier une ligne

Utilisez un `IconButton` avec un libellé précis, `aria-expanded` et `aria-controls` relié à un identifiant React stable. Gardez le conteneur dans la page avec `hidden` lorsqu’il est fermé. Le chevron indique le sens, sans pastille supplémentaire sur la ligne sélectionnée. Le bouton conserve sa cible, son retour à la pression et son contour de focus. Les déclencheurs de menus avec `aria-haspopup` conservent leur fond d’ouverture.

## Jetons et profils de thème

- 322 jetons `--cgm-*` : couleurs (texte, surfaces, bordures, anneau, remplissages, champs, infobulle, menu, interrupteur, case, contrôle segmenté, code), intentions (`<couleur>-<variante>-<partie>` et `<couleur>-text`), typographie, espacement, rayons, `corner-shape`, tailles/gouttières/icônes/rayons de contrôles, métriques de menus, infobulles, popovers et dialogues, ombres et mouvement. Table complète et valeurs : [tokens.md](../research/ui-kit/tokens.md).
- Défauts dans `@layer cgm-defaults` sur `:root` (clair/sombre par `light-dark()`).
- Le [moteur de thème](../../packages/codex-adapter/src/theme) installe au démarrage le thème du profil de build choisi par `selectProfile`, puis le retire à l'arrêt du cœur. Le [thème 26.1201](../../packages/codex-adapter/src/profiles/26-1201/theme.ts) définit les associations de jetons. [Le thème de 26.1209](../../packages/codex-adapter/src/profiles/26-1209/theme.ts) les hérite et ajoute ses surcharges CSS. Une version inconnue reçoit le thème historique, sans ces surcharges.
- Une valeur qui commence par `--` désigne une variable Codex avec repli sur le défaut du kit. Les autres valeurs sont des expressions CSS. Si des variables manquent, la console affiche `[chatgpt-mod] theme …: n Codex variable(s) missing`. Le nom de thème affiché est `26.1201` pour les associations historiques, y compris quand elles sont héritées par 26.1209.
- **Nouveau build Codex**. Relancer la mesure, comparer à la [table des jetons](../research/ui-kit/tokens.md) et déclarer les différences dans `src/profiles/<build>/theme.ts`. Le profil de build expose ce thème dans son champ `theme` et s’enregistre dans [`profiles.ts`](../../packages/codex-adapter/src/profiles.ts).

## Preview (`apps/preview`, plugin `design-preview`)

Ajouter `--examples` à la commande `launch` pour charger la galerie. La galerie s'ouvre dans un onglet de Codex en affichage complet, depuis son entrée « Design system » de la navigation principale ou avec Ctrl+Alt+Maj+D (qui le referme s'il est actif) ; sur un build sans onglets, le raccourci ouvre un panneau latéral non modal sur `Anchors.App.Overlay` ([ADR 0022](../adr/0022-onglets-de-plugin-dans-la-barre-de-codex.md)). Elle a sept onglets : Jetons (nuanciers par groupe, intentions, typographie, rayons, ombres, mouvement), Icônes (grille filtrable), Boutons (couleurs × variantes, tailles, formes, états), Champs (champs, recherche, listes, interrupteurs, cases, segmenté, onglets), Calques (menus, menu contextuel, popover, infobulles, dialogue, panneau, toasts), Listes (lignes de barre latérale, en-têtes repliables, Paramètres, cartes, badges, touches, spinners) et Fidélité (scènes de Codex reconstruites pour les captures). Le plugin n'utilise que le SDK et le kit (lint de la règle d'or). Il monte aussi le `Toaster`.

## Fidélité

La fidélité est désormais mesurée par build (styles calculés, 100 mesures sur 26.1201, 92 identiques) et le rendu du kit protégé par une suite visuelle : voir [fidelity.md](fidelity.md). Dans Codex, le cœur dessine les icônes du kit avec les glyphes de l'app et règle la forme par défaut des boutons sur celle de l'app ([ADR 0016](../adr/0016-composants-codex-reutilises.md)).

Captures du 2026-12-10, copie patchée isolée, Codex 26.1201.41126 à gauche, kit à droite (scène « Fidélité » de la preview). Le thème clair est forcé par `data-theme="light"` sur la copie de test.

| Scène                        | Codex                                          | Kit                                          |
| ---------------------------- | ---------------------------------------------- | -------------------------------------------- |
| Paramètres › Général, sombre | ![](../assets/ui-kit/codex-settings-dark.png)  | ![](../assets/ui-kit/kit-settings-dark.png)  |
| Paramètres › Général, clair  | ![](../assets/ui-kit/codex-settings-light.png) | ![](../assets/ui-kit/kit-settings-light.png) |
| Menu du compte, sombre       | ![](../assets/ui-kit/codex-menu-dark.png)      | ![](../assets/ui-kit/kit-menu-dark.png)      |
| Menu du compte, clair        | ![](../assets/ui-kit/codex-menu-light.png)     | ![](../assets/ui-kit/kit-menu-light.png)     |
| Barre latérale, sombre       | ![](../assets/ui-kit/codex-sidebar-dark.png)   | ![](../assets/ui-kit/kit-sidebar-dark.png)   |
| Barre latérale, clair        | ![](../assets/ui-kit/codex-sidebar-light.png)  | ![](../assets/ui-kit/kit-sidebar-light.png)  |

Mesuré égal : hauteurs (lignes de 30 px, contrôles de 28 px), rayons (10, 12, 16), padding des items de menu (5×8), lignes de Paramètres (12×16, gap 24, libellé 13 px medium, description secondaire), interrupteur 32×20, menu translucide flouté, couleurs des deux thèmes (même variables). Écarts de l'époque, depuis traités : icônes au trait (dans Codex, glyphes de l'app pour 51 noms) et largeur minimale des menus (180 px = celle des menus à popover natif de Codex ; 228 px est la largeur propre du menu du compte). Restent : pas de sous-menus ni d'avatar, sélection de la barre latérale non reproduite à l'identique quand le fond d'écran teinte la sidebar (même variables, pas vérifié).

Galerie complète : [jetons](../assets/ui-kit/preview-tokens-dark.png), [icônes](../assets/ui-kit/preview-icons-dark.png), [boutons sombre](../assets/ui-kit/preview-buttons-dark.png) / [clair](../assets/ui-kit/preview-buttons-light.png), [champs sombre](../assets/ui-kit/preview-forms-dark.png) / [clair](../assets/ui-kit/preview-forms-light.png), [calques](../assets/ui-kit/preview-overlays-dark.png), [listes](../assets/ui-kit/preview-lists-dark.png), [fidélité](../assets/ui-kit/preview-fidelity-dark.png), [infobulle](../assets/ui-kit/kit-tooltip-dark.png), [menu au clavier](../assets/ui-kit/kit-menu-keyboard-dark.png), [menu contextuel](../assets/ui-kit/kit-context-menu-dark.png), [toasts](../assets/ui-kit/kit-toast-dark.png), [vue d'ensemble](../assets/ui-kit/live-overview-dark.png).

## Vérifié en direct (copie isolée, port 9341)

- Profil de thème installé, `--cgm-*` résolus sur les variables Codex en clair et en sombre ; aucune variable Codex manquante après correction de `menu-padding`.
- Panneau de preview ouvert par le raccourci, modal puis non modal ; menus (ouverture, flèches, Échap avec focus rendu, second clic sur le déclencheur qui referme), menu contextuel, infobulle avec raccourci, toasts, positionnement par ancre au-dessus d'un dialogue.
- `SearchField` du plugin project-filter rendu dans la barre latérale avec le nouveau style.

Non vérifié en direct : la sous-arborescence teintée de la sidebar (préréglage avec fond d'écran), le passage de thème en cours de session sur une fenêtre visible (la copie de test était occultée, les transitions CSS y restent figées jusqu'au rendu suivant), les autres préréglages d'apparence, une fenêtre détachée.

## Tests

`packages/ui/test` (Testing Library + user-event + Happy DOM) : boutons et infobulles, menus, menu contextuel et select, contrôles, dialogues, champs, affichage (Kbd, icônes, badges, lignes, Paramètres, toasts), contrat des jetons. `packages/codex-adapter/test/theme/theme.test.ts` : le profil couvre tous les jetons et se retire à l'arrêt ; `overlay.test.tsx` : l'hôte de l'overlay n'est plus déplacé quand l'app ajoute des nœuds à `<body>`. `apps/preview/test` : onglets, matrice des boutons, scène de fidélité, raccourci et dégradation `Unsupported`.

## Points ouverts

- `Toaster` monté par chaque plugin qui en veut un : à remplacer par un service de notifications du cœur pour éviter les doublons.
- Sous-menus, `RadioGroup`, `Avatar`, `Alert`, recherche dans `Select`, pouce glissant du contrôle segmenté.
- Diagnostics du thème dans `__chatgptMod.diagnostics()` (aujourd'hui un avertissement console) : demande un petit changement du loader.
- `docs/specs/plugin-api.md` cite encore `colorTokens`/`cssVar` de l'ancien squelette (à aligner à la fusion).
