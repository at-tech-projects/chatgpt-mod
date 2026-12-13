# Kit de composants React

Importer les composants depuis `@chatgpt-mod/ui` et les rendre dans une vue montée avec le SDK. L’hôte fournit React et adapte les styles au profil Codex. Les variables `--cgm-*` et les composants évitent de dépendre de la structure de l’application. `KitHost` est réservé au cœur.

## Exemple de réglage persistant

```tsx
import {
  Anchors,
  definePlugin,
  defineSetting,
  mount,
  Settings,
  Slots,
  useSetting,
} from "@chatgpt-mod/sdk"
import { SettingsRow, SettingsSection, Switch } from "@chatgpt-mod/ui"
import { Effect, Schema } from "effect"

const compact = defineSetting("compact", Schema.Boolean, false)

const Preferences = () => {
  const [checked, setChecked] = useSetting(compact)
  return (
    <SettingsSection title="Affichage">
      <SettingsRow
        label="Mode compact"
        control={({ labelId }) => (
          <Switch aria-labelledby={labelId} checked={checked} onCheckedChange={setChecked} />
        )}
      />
    </SettingsSection>
  )
}

export const plugin = definePlugin({
  id: "sample-preferences",
  inject: [Slots, Settings],
  config: Schema.Struct({}),
  setup: () => mount(Anchors.Settings.Section, Preferences).pipe(Effect.asVoid),
})
```

Le contrôle lit la valeur enregistrée à chaque ouverture de la page. `false` est le repli si elle manque ou ne satisfait pas le schéma. La ligne fournit le nom accessible de l’interrupteur. L’exemple enregistre uniquement la préférence.

## Composants

Les contrôles comme `Switch` peuvent gérer leur état initial ou recevoir une valeur et une fonction de mise à jour. `SearchField` exige `value` et `onChange`. Les signatures exactes figurent dans les [déclarations du kit](../../packages/ui/src/index.ts).

| Composant                                        | API principale                                                                                                                                                                                                                                                                   | Accessibilité et clavier                                                                                                                                                                            |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                                         | `color` (primary, secondary, danger, success, warning, info, discovery, caution ; secondary par défaut), `variant` (solid, soft par défaut, outline, ghost), `size` (3xs…3xl, md = 28 px), `pill`, `block`, `icon`, `trailingIcon`, `loading`, `selected`, + props de `<button>` | `type="button"` par défaut ; `loading` → `aria-busy`, clics ignorés                                                                                                                                 |
| `IconButton`                                     | `icon`, `label` (nom accessible), `tooltip` (true = label, texte, ou false), `shortcut` ; ghost, pill, md par défaut                                                                                                                                                             | nom par `aria-label`, infobulle au survol et au focus                                                                                                                                               |
| `Icon`, `icons`, `iconNames`                     | `name` (voir `iconNames`) ou glyphe `{ paths }`, `size`, `label`                                                                                                                                                                                                                 | décorative (`aria-hidden`) sans `label`, `role="img"` avec                                                                                                                                          |
| `Tooltip`                                        | `content`, `shortcut`, `placement`, un enfant déclencheur                                                                                                                                                                                                                        | `role="tooltip"`, `aria-describedby` (sauf s'il répète le nom), délai 400 ms, Échap                                                                                                                 |
| `Menu`, `MenuItem`, `MenuSeparator`, `MenuLabel` | `trigger`, `label`, `placement`, `open`/`onOpenChange` ; item : `icon`, `description`, `shortcut` (affiché), `tone="danger"`, `disabled`, `checked`, `keepOpen`, `onSelect`                                                                                                      | `aria-haspopup=menu`, ↓/↑ sur le déclencheur ouvre sur le premier/dernier item, flèches, Début/Fin, première lettre, Entrée, Échap et clic extérieur ferment, focus rendu au déclencheur, Tab ferme |
| `ContextMenu`                                    | `menu` (items), enfants ciblés, `label`                                                                                                                                                                                                                                          | clic droit au pointeur, Maj+F10 ou touche Menu au focus                                                                                                                                             |
| `Popover`                                        | `trigger`, `label`, `placement`, contenu libre                                                                                                                                                                                                                                   | panneau `role="dialog"` non modal, focus à l'ouverture, Échap                                                                                                                                       |
| `Select`                                         | `options` (`value`, `label`, `description`, `icon`, `disabled`), `value`/`defaultValue`/`onChange`, `label`, `placeholder`, `variant` (toolbar, ghost), `size`                                                                                                                   | combobox + listbox, ↓/↑ ouvrent sur l'option choisie, première lettre, Entrée choisit et referme                                                                                                    |
| `TextField`, `TextArea`                          | `label`, `description`, `error`, valeur contrôlée ou initiale, variante outline ou soft et propriétés natives. `TextField` accepte aussi `icon`, `size` et `suffix`.                                                                                                             | label lié, `aria-describedby` vers l'aide ou l'erreur, `aria-invalid`                                                                                                                               |
| `SearchField`                                    | `value`, `onChange`, `placeholder`, `shortcut`, `label`                                                                                                                                                                                                                          | `searchbox`, raccourci qui focalise, Échap vide, bouton « Clear ». Encart de 8 px pour les en-têtes de liste                                                                                        |
| `Switch`                                         | `checked`/`defaultChecked`/`onCheckedChange`, `size` (md, sm), libellé en enfant ou `aria-label(ledby)`                                                                                                                                                                          | `role="switch"`, Espace ou Entrée                                                                                                                                                                   |
| `Checkbox`                                       | `checked`, `defaultChecked`, `onCheckedChange`, `indeterminate`, `description`, `disabled`, `aria-label`                                                                                                                                                                         | case native, état mixte                                                                                                                                                                             |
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

`SelectOption<V extends string>` décrit une option de `Select`. Fournir une valeur stable `value: V` et un libellé `label: ReactNode`. Les champs `description`, `icon` et `disabled` sont facultatifs. Pour une sélection contrôlée, transmettre `value` et conserver la nouvelle valeur reçue par `onChange(value)`.

## Édition visuelle de Markdown

`MarkdownEditor` reçoit `label: string`, `value: string`, `onChange: (markdown: string) => void` et, en option, `disabled: boolean`, `placeholder: string` et `onFiles: (files: FileList) => void`. Le rappel de changement doit actualiser la valeur contrôlée.

```tsx
const [body, setBody] = useState("")
return <MarkdownEditor label="Description" value={body} onChange={setBody} />
```

Le champ affiche le document dès l’ouverture. Une sélection propose titres, listes, tâches, gras, italique, code, tableau et lien HTTP(S). Échap ferme les commandes. Le collage prend le Markdown ou le texte brut et préserve le texte littéral dans le code. Les fichiers collés ou déposés sont remis à `onFiles` si fourni. Le champ ne stocke et ne transmet aucun fichier. Les références aux images distantes sont inertes et le HTML du presse-papiers est ignoré.

Après édition, la sérialisation peut normaliser les espaces ou les marqueurs. Pour conserver exactement un format source ou des extensions Markdown non prises en charge, utiliser `TextArea`. Le composant repose sur le moteur de rendu de la fenêtre sur les deux plateformes, indépendamment du profil Codex. Voir les [tests du champ](../../packages/ui/test/fields/markdown-editor.test.tsx) et la [décision d’intégration](../adr/0039-edition-markdown.md).

## Thème

`cssVar("surface")` renvoie `var(--cgm-surface)`. Utiliser `tokenNames` pour parcourir les jetons, `tokenDefault` pour lire leur valeur de repli et `iconNames` pour les noms d’icônes. La feuille du kit définit les valeurs par défaut dans `@layer cgm-defaults`. Le [moteur de thème](../../packages/codex-adapter/src/theme) installe les associations du profil sélectionné. Le [thème du build 26.1209.22210](../../packages/codex-adapter/src/profiles/26-1209/theme.ts) hérite des associations historiques et ajoute ses surcharges. Une version inconnue reçoit le profil historique.

Les raccourcis du kit interprètent `mod` comme Commande sur macOS et Ctrl sur Windows. Le libellé `shortcut` d’une entrée de menu indique le raccourci à l’écran. Pour lui associer une action, enregistrer le raccourci séparément. Le [cœur monte un seul Toaster par fenêtre](../../packages/codex-adapter/src/page/notifications.ts). Utiliser `toast.show` dans une vue ou injecter `Notifications` pour appeler `notify` depuis un Effect.

## Fidélité

Les [tests du kit](../../packages/ui/test) couvrent les interactions au clavier, les noms accessibles, les contrôles et les jetons. Les [tests du thème](../../packages/codex-adapter/test/theme/theme.test.ts) couvrent les associations de l’adaptateur. Ces tests hors ligne ne mesurent ni les pixels ni le rendu natif sur Windows et macOS. Les [contrôles de fidélité par build](fidelity.md) traitent les mesures de styles et les références visuelles.
