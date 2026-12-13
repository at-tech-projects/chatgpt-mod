# Design system de Codex 26.1201 — recherche

Cartographie du design system du renderer Codex (app 26.1201.41126, MSIX 26.1201.5006.0), faite le 2026-12-10 pour construire `@chatgpt-mod/ui`. Elle sert de référence pour [le thème du profil 26.1201](../../../packages/codex-adapter/src/profiles/26-1201/theme.ts) et comme point de comparaison pour les nouveaux builds. Les mesures et les captures ci-dessous proviennent de Windows. Les [références macOS](../../specs/fidelity.md#références-macos) suivent leur propre protocole visuel.

- [tokens.md](tokens.md) : les 322 jetons du kit, la variable Codex associée et leurs valeurs mesurées en clair et en sombre.
- [components.md](components.md) : catalogue des composants Codex, variantes, états, jetons et équivalent dans le kit.
- Captures : [docs/assets/ui-kit](../../assets/ui-kit).

## Sources et méthode

1. **Statique** : extraction en lecture seule de `webview.asar` (`Documents/Codex/2026-12-10/est-il/work/extracted/26.1201.41126/webview/webview`). La feuille principale `assets/async/1fb245946cf5.css` (1,5 Mo, 13 565 règles) porte la couche `theme` ; les modules CSS des composants (`.Button-bP61lc`, `.Switch-…`) sont répartis dans environ 600 fichiers `assets/async/*.css`. Un petit analyseur CSS (scripts dans `work/ui-kit`, hors dépôt) a extrait les déclarations par sélecteur, dédupliqué les règles de chaque module et listé leurs attributs `data-*`.
2. **Live** : copie patchée isolée (`CHATGPT_MOD_HOME=%LOCALAPPDATA%\\chatgpt-mod-ui`, port 9341), inspection CDP : `getComputedStyle` sur les vrais éléments (barre latérale, menu du compte, page Paramètres), résolution de chaque variable dans les deux thèmes, captures. Le thème clair a été obtenu en posant `data-theme="light"` sur `<html>` dans la seule copie de test (non persistant) : l'émulation `prefers-color-scheme` ne suffit pas, Codex pilote le thème depuis le main process.

## Ce qu'il faut retenir

**Un design system à base de variables, en trois couches.** Codex embarque le design system d'OpenAI (même anatomie que le kit public « Apps SDK UI ») compilé avec Tailwind 4 :

1. Primitives : palettes `--gray-0…1000`, `--blue-25…1000` etc., alphas `--alpha-04…70`, `--spacing: .25rem`, rayons `--radius-2xs…4xl`.
2. Sémantique : environ 400 variables `--color-{background,text,border,ring}-{couleur}-{variante}[-hover|-active]` (couleurs `primary`/`accent`, `secondary`, `danger`, `success`, `warning`, `caution`, `info`, `discovery` ; variantes `solid`, `soft[-alpha]`, `outline`, `ghost`, `surface`), plus `--color-text[-secondary|-tertiary|-emphasis]`, `--color-surface[-elevated[-secondary]]`, `--color-border[-subtle|-strong]`, `--color-ring`.
3. Composants : `--control-size-4xs…3xl` (20 à 48 px), `--control-gutter-*`, `--control-icon-size-*`, `--control-radius-*`, `--menu-*`, `--tooltip-*`, `--switch-*`, `--badge-*`, `--segmented-control-*`, `--dialog-*`, `--input-*`.

Les couleurs utilisent souvent `light-dark()` et sont redéclarées sur `:where(:root),:where([data-theme])` : un sous-arbre peut changer de thème. Les composants (modules CSS) ne lisent que les couches 2 et 3.

**Une feuille de thème générée à l'exécution.** `<style data-codex-app-themes>` (27 Ko) définit pour le préréglage d'apparence choisi (« codex », « catppuccin », « nord »… une trentaine dans le CSS) et l'accent courant les variables `--app-color-*` et surcharge une partie de la couche sémantique, une fois pour `[data-theme=light]` et une fois pour `[data-theme=dark]`. Sur Windows, `<html>` porte aussi un style inline avec la taille de police (`--text-sm: 13px`, `--text-base: 14px`, `--page-font-scale`). Conséquence pour le kit : lire les variables Codex au moment du rendu suit automatiquement le thème, l'accent, le préréglage et l'échelle de police ; copier des valeurs ne le ferait pas.

**Typographie.** L'interface Windows utilise la police système (`--font-ui-family` → `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`), en graisse `--font-ui-weight: 430`, 13 px pour les contrôles et les menus, 14 px pour le corps. Les 25 woff2 servent à d'autres usages : OpenAI Sans (Regular, Medium, Semibold) et OpenAI Serif Light pour des surfaces de marque (`--font-openai-sans`), Carlito pour les documents, KaTeX pour les formules. Le kit n'embarque aucune police : il lit `--font-sans`/`--font-mono`.

**Icônes.** Les icônes de l'interface sont des composants React compilés dans le bundle (SVG inline 20×20 ou 16×16, `fill="currentColor"`, classe `Icon-X4VkKC`, `data-no-autosize` quand la taille est imposée). Les 2 704 `.svg` d'`assets` sont des logos d'apps et des icônes de fichiers chargés en `<img>`. Il n'y a pas de registre adressable à l'exécution : le kit a son propre registre (décision dans l'ADR 0008).

**Calques.** Codex utilise déjà les popovers natifs pour ses menus récents (`popover="auto"`, `data-anchor-positioning="native"`, invocateurs `commandfor`/`command="toggle-popover"`, `focusgroup="menu"`) à côté de menus Radix plus anciens (`data-radix-menu-content`). owl annonce Chrome 158 : Popover API (dont `popover="hint"`), positionnement par ancre CSS (`anchor-name`, `position-area`, `position-try-fallbacks`), `corner-shape` et `<dialog>` modal sont disponibles. Les z-index d'application plafonnent à `--max-app-overlay-z-index: 2147480000`.

**Mouvement.** `--transition-duration-basic .15s`, `-moderate .2s`, `-relaxed .3s` ; courbes `--cubic-enter` (0.19, 1, 0.22, 1), `--cubic-exit`, `--cubic-move`, ressort `--ease-spring-snappy` (`linear()`). Les boutons rétrécissent à l'appui (`transform: scale(var(--scale))` sur `::before`). La préférence de mouvement réduit passe par `:root[data-reduced-motion]`.

**Fuites CSS.** Tout le CSS de Codex est en cascade layers (`@layer properties, theme, base, components, utilities`, ordre fixé dans `index.html`) sauf quelques règles ciblées (`code, pre { font-family }`, règles `:root[data-appearance-preset]`). Des règles hors couche avec des classes préfixées gagnent donc sur Codex sans `!important`, et Codex ne touche pas aux classes `cgm-*`.

## Limites

- Mesures faites sur un seul préréglage (« codex » + accent blanc de l'utilisateur, fond #181818) ; les valeurs par défaut du kit en héritent. Un autre préréglage change les valeurs, pas les noms.
- Les états `:hover`/`:active` des composants Codex ont été relevés dans le CSS, pas tous vérifiés en direct.
- Le composer, les blocs de code et les avatars sont décrits mais pas reproduits (voir components.md).
