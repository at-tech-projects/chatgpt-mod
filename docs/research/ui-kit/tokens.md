# Jetons du kit et correspondance Codex 26.1201

Ces valeurs sont un relevé Windows. Le [profil 26.1209](../../../packages/codex-adapter/src/profiles/26-1209/theme.ts) ajoute ses propres surcharges. La suite visuelle macOS utilise un [instantané séparé](../../../tools/visual/fixtures/codex-theme-macos.json).

Cette table présente, pour chaque jeton `--cgm-*` du kit, la variable ou l'expression Codex définie par [le profil 26.1201](../../../packages/codex-adapter/src/profiles/26-1201/theme.ts) et les valeurs calculées en clair et en sombre. Les valeurs ont été mesurées le 2026-12-10 sur 26.1201.41126, avec l'apparence « ChatGPT », et servent aussi de valeurs par défaut au kit (`packages/ui/src/theme`).

## Couleurs sémantiques

| Jeton                              | Codex                                         | Clair     | Sombre    |
| ---------------------------------- | --------------------------------------------- | --------- | --------- |
| `--cgm-text`                       | `--color-text`                                | #1a1c1f   | #ffffff   |
| `--cgm-text-secondary`             | `--color-text-secondary`                      | #121c2ea6 | #f3ffffa6 |
| `--cgm-text-tertiary`              | `--color-text-tertiary`                       | #121a2f7e | #f3ffff7f |
| `--cgm-text-emphasis`              | `--color-text-emphasis`                       | #1a1c1f   | #ffffff   |
| `--cgm-text-disabled`              | `--color-text-disabled`                       | #121a2f7e | #f3ffff7f |
| `--cgm-text-inverse`               | `--color-text-inverse`                        | #ffffff   | #0d0d0d   |
| `--cgm-text-link`                  | `--link-primary-text-color`                   | #2c67c5   | =         |
| `--cgm-text-link-hover`            | `--link-primary-text-color-hover`             | #2c67c5   | =         |
| `--cgm-surface`                    | `--color-token-main-surface-primary`          | #ffffff   | #15181d   |
| `--cgm-surface-secondary`          | `--color-surface-secondary`                   | #f4f6fb   | #121419   |
| `--cgm-surface-tertiary`           | `--color-surface-tertiary`                    | #fdffff   | #25282e   |
| `--cgm-surface-elevated`           | `--color-surface-elevated`                    | #fdfffff5 | #33363cf5 |
| `--cgm-surface-elevated-secondary` | `--color-surface-elevated-secondary`          | #ffffff   | #2a2d33   |
| `--cgm-surface-control`            | `--color-token-dropdown-background`           | #ffffff   | #2a2d33   |
| `--cgm-surface-sidebar`            | `--color-token-side-bar-background`           | #f4f6fb   | #121419   |
| `--cgm-border`                     | `--color-border`                              | #1a1a1a14 | #ffffff15 |
| `--cgm-border-subtle`              | `--color-border-subtle`                       | #1515150c | #ffffff0b |
| `--cgm-border-strong`              | `--color-border-strong`                       | #1a1a221e | #ffffff28 |
| `--cgm-border-overlay`             | `--color-border-overlay`                      | #1a1a1a14 | #ffffff15 |
| `--cgm-ring`                       | `--color-ring`                                | #000000   | #ffffff   |
| `--cgm-fill-hover`                 | `--color-background-secondary-ghost-hover`    | #1224240e | #ffffff14 |
| `--cgm-fill-active`                | `--color-background-secondary-ghost-active`   | #1919211f | #ffffff29 |
| `--cgm-fill-selected`              | `--color-token-list-hover-background`         | #1224240e | #ffffff14 |
| `--cgm-fill-soft`                  | `--color-background-neutral-soft-alpha`       | #fdfffff5 | #ffffff08 |
| `--cgm-fill-disabled`              | `--color-background-disabled`                 | #1414270d | #ffffff0d |
| `--cgm-border-disabled`            | `--color-border-disabled`                     | #2222220f | #ffffff0f |
| `--cgm-backdrop`                   | `--modal-backdrop-background`                 | #0000004d | #00000080 |
| `--cgm-input-border`               | `--color-border-secondary-outline`            | #1a1a221e | #ffffff28 |
| `--cgm-input-border-hover`         | `--input-outline-border-color-hover`          | #1c1c2040 | #ffffff4c |
| `--cgm-input-border-focus`         | `--input-outline-border-color-focus`          | #1a1c2080 | #ffffff80 |
| `--cgm-input-border-invalid`       | `--input-border-color-invalid`                | #e02e2a   | #ba2623   |
| `--cgm-input-placeholder`          | `--input-placeholder-text-color`              | #121a2f7e | #f3ffff7f |
| `--cgm-input-soft-bg`              | `--input-soft-background-color`               | #fdfffff5 | #ffffff08 |
| `--cgm-tooltip-bg`                 | `--tooltip-background-color`                  | #1a1c1f   | #2a2d33   |
| `--cgm-tooltip-text`               | `--tooltip-text-color`                        | #ffffff   | =         |
| `--cgm-tooltip-border`             | `--tooltip-border-color`                      | #ffffff0d | =         |
| `--cgm-tooltip-shortcut-bg`        | `--tooltip-shortcut-background-color`         | #ffffff40 | =         |
| `--cgm-menu-bg`                    | `--color-surface-elevated-secondary` (opaque) | #ffffff   | #2a2d33   |
| `--cgm-menu-item-hover`            | `--menu-item-background-color`                | #1224240e | #ffffff14 |
| `--cgm-switch-track`               | `--switch-track-color`                        | #1d1d1d1a | #ffffff1a |
| `--cgm-switch-track-hover`         | `--switch-track-color-hover`                  | #1d1d1d1a | #ffffff1a |
| `--cgm-switch-track-checked`       | `--switch-track-color-checked`                | #000000   | #ffffff   |
| `--cgm-switch-track-disabled`      | `--switch-track-color-disabled`               | #ebedf2   | #2d3036   |
| `--cgm-switch-thumb`               | `--switch-thumb-color`                        | #ffffff   | =         |
| `--cgm-switch-thumb-checked`       | `--switch-thumb-color-checked`                | #ffffff   | #000000   |
| `--cgm-checkbox-checked-bg`        | `--checkbox-checked-background-color`         | #000000   | #ffffff   |
| `--cgm-checkbox-checked-mark`      | `--checkbox-checked-mark-color`               | #ffffff   | #000000   |
| `--cgm-segmented-bg`               | `--segmented-control-background`              | #ebedf2   | #0b0d12   |
| `--cgm-segmented-thumb`            | `--segmented-control-thumb-background`        | #fdffff   | #2d3036   |
| `--cgm-codeblock-bg`               | `--color-token-text-code-block-background`    | #1515150c | #ffffff0d |

## Intentions (boutons, badges, toasts)

| Jeton                                  | Codex                                            | Clair     | Sombre    |
| -------------------------------------- | ------------------------------------------------ | --------- | --------- |
| `--cgm-primary-solid-bg`               | `--color-background-primary-solid`               | #1a1c1f   | #ffffff   |
| `--cgm-primary-solid-bg-hover`         | `--color-background-primary-solid-hover`         | #2e3034   | #e9edf5   |
| `--cgm-primary-solid-bg-active`        | `--color-background-primary-solid-active`        | #3f4145   | #d8dce4   |
| `--cgm-primary-solid-text`             | `--color-text-primary-solid`                     | #ffffff   | #2a2d33   |
| `--cgm-primary-solid-ring`             | `--color-ring-primary-solid`                     | #000000   | #ffffff   |
| `--cgm-primary-soft-bg`                | `--color-background-accent-soft-alpha`           | #0000001a | #ffffff1a |
| `--cgm-primary-soft-bg-hover`          | `--color-background-accent-soft-alpha-hover`     | #0000002b | #ffffff2b |
| `--cgm-primary-soft-bg-active`         | `--color-background-accent-soft-alpha-active`    | #00000040 | #ffffff40 |
| `--cgm-primary-soft-text`              | `--color-text-accent-soft`                       | #000000   | #ffffff   |
| `--cgm-primary-soft-ring`              | `--color-ring-primary-soft`                      | #000000   | #ffffff   |
| `--cgm-primary-outline-border`         | `--color-border-primary-outline`                 | #1a1a221e | #ffffff28 |
| `--cgm-primary-outline-border-hover`   | `--color-border-primary-outline-hover`           | #191e1e33 | #ffffff4c |
| `--cgm-primary-outline-bg-hover`       | `--color-background-primary-outline-hover`       | #33333305 | #ffffff0a |
| `--cgm-primary-outline-bg-active`      | `--color-background-primary-outline-active`      | #1a1a1a0a | #ffffff0f |
| `--cgm-primary-outline-text`           | `--color-text-primary-outline`                   | #1a1c1f   | #ffffff   |
| `--cgm-primary-outline-text-hover`     | `--color-text-primary-outline-hover`             | #1a1c1f   | #ffffff   |
| `--cgm-primary-outline-ring`           | `--color-ring-primary-outline`                   | #000000   | #ffffff   |
| `--cgm-primary-ghost-bg-hover`         | `--color-background-accent-ghost-hover`          | #0000002b | #ffffff2b |
| `--cgm-primary-ghost-bg-active`        | `--color-background-accent-ghost-active`         | #00000040 | #ffffff40 |
| `--cgm-primary-ghost-text`             | `--color-text-accent-ghost`                      | #000000   | #ffffff   |
| `--cgm-primary-ghost-text-hover`       | `--color-text-accent-ghost-hover`                | #1f1f1f   | #e0e0e0   |
| `--cgm-primary-ghost-ring`             | `--color-ring-primary-ghost`                     | #000000   | #ffffff   |
| `--cgm-primary-text`                   | `--color-text-accent`                            | #000000   | #ffffff   |
| `--cgm-secondary-solid-bg`             | `--color-background-secondary-solid`             | #1515150c | #ffffff0d |
| `--cgm-secondary-solid-bg-hover`       | `--color-background-secondary-solid-hover`       | #1224240e | #ffffff14 |
| `--cgm-secondary-solid-bg-active`      | `--color-background-secondary-solid-active`      | #1515150c | #ffffff0d |
| `--cgm-secondary-solid-text`           | `--color-text-secondary-solid`                   | #111b2eb1 | #f4ffffb5 |
| `--cgm-secondary-solid-ring`           | `--color-ring-secondary-solid`                   | #000000   | #ffffff   |
| `--cgm-secondary-soft-bg`              | `--color-background-secondary-soft-alpha`        | #1224240e | #ffffff14 |
| `--cgm-secondary-soft-bg-hover`        | `--color-background-secondary-soft-alpha-hover`  | #1919211f | #ffffff29 |
| `--cgm-secondary-soft-bg-active`       | `--color-background-secondary-soft-alpha-active` | #191f1f29 | #ffffff33 |
| `--cgm-secondary-soft-text`            | `--color-text-secondary-soft`                    | #1a1c1f   | #ffffff   |
| `--cgm-secondary-soft-ring`            | `--color-ring-secondary-soft`                    | #000000   | #ffffff   |
| `--cgm-secondary-outline-border`       | `--color-border-secondary-outline`               | #1a1a221e | #ffffff28 |
| `--cgm-secondary-outline-border-hover` | `--color-border-secondary-outline-hover`         | #191e1e33 | #ffffff4c |
| `--cgm-secondary-outline-bg-hover`     | `--color-background-secondary-outline-hover`     | #33333305 | #ffffff0a |
| `--cgm-secondary-outline-bg-active`    | `--color-background-secondary-outline-active`    | #1a1a1a0a | #ffffff0f |
| `--cgm-secondary-outline-text`         | `--color-text-secondary-outline`                 | #121c2ea6 | #f3ffffa6 |
| `--cgm-secondary-outline-text-hover`   | `--color-text-secondary-outline-hover`           | #1a1c1f   | #ffffff   |
| `--cgm-secondary-outline-ring`         | `--color-ring-secondary-outline`                 | #000000   | #ffffff   |
| `--cgm-secondary-ghost-bg-hover`       | `--color-background-secondary-ghost-hover`       | #1224240e | #ffffff14 |
| `--cgm-secondary-ghost-bg-active`      | `--color-background-secondary-ghost-active`      | #1919211f | #ffffff29 |
| `--cgm-secondary-ghost-text`           | `--color-text-secondary-ghost`                   | #121a2f7e | #f3ffff7f |
| `--cgm-secondary-ghost-text-hover`     | `--color-text-secondary-ghost-hover`             | #1a1c1f   | #ffffff   |
| `--cgm-secondary-ghost-ring`           | `--color-ring-secondary-ghost`                   | #000000   | #ffffff   |
| `--cgm-secondary-text`                 | `--color-text-secondary`                         | #121c2ea6 | #f3ffffa6 |
| `--cgm-danger-solid-bg`                | `--color-background-danger-solid`                | #e02e2a   | =         |
| `--cgm-danger-solid-bg-hover`          | `--color-background-danger-solid-hover`          | #ba2623   | =         |
| `--cgm-danger-solid-bg-active`         | `--color-background-danger-solid-active`         | #ba2623   | =         |
| `--cgm-danger-solid-text`              | `--color-text-danger-solid`                      | #ffffff   | =         |
| `--cgm-danger-solid-ring`              | `--color-ring-danger-solid`                      | #ff8583   | =         |
| `--cgm-danger-soft-bg`                 | `--color-background-danger-soft-alpha`           | #f9443e29 | =         |
| `--cgm-danger-soft-bg-hover`           | `--color-background-danger-soft-alpha-hover`     | #f8423f4d | =         |
| `--cgm-danger-soft-bg-active`          | `--color-background-danger-soft-alpha-active`    | #f8423f4d | =         |
| `--cgm-danger-soft-text`               | `--color-text-danger-soft-alpha`                 | #ba2623   | #fa423e   |
| `--cgm-danger-soft-ring`               | `--color-ring-danger-soft`                       | #ff8583   | =         |
| `--cgm-danger-outline-border`          | `--color-border-danger-outline`                  | #e02e2a   | =         |
| `--cgm-danger-outline-border-hover`    | `--color-border-danger-outline-hover`            | #e02e2a   | =         |
| `--cgm-danger-outline-bg-hover`        | `--color-background-danger-outline-hover`        | #ff404014 | =         |
| `--cgm-danger-outline-bg-active`       | `--color-background-danger-outline-active`       | #ff404014 | =         |
| `--cgm-danger-outline-text`            | `--color-text-danger-outline`                    | #e02e2a   | =         |
| `--cgm-danger-outline-text-hover`      | `--color-text-danger-outline-hover`              | #e02e2a   | =         |
| `--cgm-danger-outline-ring`            | `--color-ring-danger-outline`                    | #ff8583   | =         |
| `--cgm-danger-ghost-bg-hover`          | `--color-background-danger-ghost-hover`          | #f9443e29 | =         |
| `--cgm-danger-ghost-bg-active`         | `--color-background-danger-ghost-active`         | #f9443e29 | =         |
| `--cgm-danger-ghost-text`              | `--color-text-danger-ghost`                      | #e02e2a   | =         |
| `--cgm-danger-ghost-text-hover`        | `--color-text-danger-ghost-hover`                | #e02e2a   | =         |
| `--cgm-danger-ghost-ring`              | `--color-ring-danger-ghost`                      | #ff8583   | =         |
| `--cgm-danger-text`                    | `--color-text-danger`                            | #911e1b   | #e02e2a   |
| `--cgm-success-solid-bg`               | `--color-background-success-solid`               | #00a240   | #008635   |
| `--cgm-success-solid-bg-hover`         | `--color-background-success-solid-hover`         | #00a240   | #008635   |
| `--cgm-success-solid-bg-active`        | `--color-background-success-solid-active`        | #00a240   | #008635   |
| `--cgm-success-solid-text`             | `--color-text-success-solid`                     | #ffffff   | =         |
| `--cgm-success-solid-ring`             | `--color-ring-success-solid`                     | #000000   | #ffffff   |
| `--cgm-success-soft-bg`                | `--color-background-success-soft-alpha`          | #07b54a26 | =         |
| `--cgm-success-soft-bg-hover`          | `--color-background-success-soft-alpha-hover`    | #03b74c4a | =         |
| `--cgm-success-soft-bg-active`         | `--color-background-success-soft-alpha-active`   | #03b74c4a | =         |
| `--cgm-success-soft-text`              | `--color-text-success-soft-alpha`                | #008635   | #04b84c   |
| `--cgm-success-soft-ring`              | `--color-ring-success-soft`                      | #000000   | #ffffff   |
| `--cgm-success-outline-border`         | `--color-border-success-outline`                 | #00a240   | #008635   |
| `--cgm-success-outline-border-hover`   | `--color-border-success-outline-hover`           | #00a240   | #008635   |
| `--cgm-success-outline-bg-hover`       | `--color-background-success-outline-hover`       | #00b34d14 | =         |
| `--cgm-success-outline-bg-active`      | `--color-background-success-outline-active`      | #00b34d14 | =         |
| `--cgm-success-outline-text`           | `--color-text-success-outline`                   | #00a240   | =         |
| `--cgm-success-outline-text-hover`     | `--color-text-success-outline-hover`             | #00a240   | =         |
| `--cgm-success-outline-ring`           | `--color-ring-success-outline`                   | #000000   | #ffffff   |
| `--cgm-success-ghost-bg-hover`         | `--color-background-success-ghost-hover`         | #07b54a26 | =         |
| `--cgm-success-ghost-bg-active`        | `--color-background-success-ghost-active`        | #07b54a26 | =         |
| `--cgm-success-ghost-text`             | `--color-text-success-ghost`                     | #00a240   | =         |
| `--cgm-success-ghost-text-hover`       | `--color-text-success-ghost-hover`               | #00a240   | =         |
| `--cgm-success-ghost-ring`             | `--color-ring-success-ghost`                     | #000000   | #ffffff   |
| `--cgm-success-text`                   | `--color-text-success`                           | #00692a   | #04b84c   |
| `--cgm-warning-solid-bg`               | `--color-background-warning-solid`               | #e25507   | =         |
| `--cgm-warning-solid-bg-hover`         | `--color-background-warning-solid-hover`         | #b9480d   | =         |
| `--cgm-warning-solid-bg-active`        | `--color-background-warning-solid-active`        | #b9480d   | =         |
| `--cgm-warning-solid-text`             | `--color-text-warning-solid`                     | #ffffff   | =         |
| `--cgm-warning-solid-ring`             | `--color-ring-warning-solid`                     | #000000   | #ffffff   |
| `--cgm-warning-soft-bg`                | `--color-background-warning-soft-alpha`          | #f96a1f29 | =         |
| `--cgm-warning-soft-bg-hover`          | `--color-background-warning-soft-alpha-hover`    | #fc6a2154 | =         |
| `--cgm-warning-soft-bg-active`         | `--color-background-warning-soft-alpha-active`   | #fc6a2154 | =         |
| `--cgm-warning-soft-text`              | `--color-text-warning-soft-alpha`                | #923b0f   | #fb6a22   |
| `--cgm-warning-soft-ring`              | `--color-ring-warning-soft`                      | #000000   | #ffffff   |
| `--cgm-warning-outline-border`         | `--color-border-warning-outline`                 | #e25507   | =         |
| `--cgm-warning-outline-border-hover`   | `--color-border-warning-outline-hover`           | #e25507   | =         |
| `--cgm-warning-outline-bg-hover`       | `--color-background-warning-outline-hover`       | #ff631c12 | =         |
| `--cgm-warning-outline-bg-active`      | `--color-background-warning-outline-active`      | #ff631c12 | =         |
| `--cgm-warning-outline-text`           | `--color-text-warning-outline`                   | #e25507   | =         |
| `--cgm-warning-outline-text-hover`     | `--color-text-warning-outline-hover`             | #e25507   | =         |
| `--cgm-warning-outline-ring`           | `--color-ring-warning-outline`                   | #000000   | #ffffff   |
| `--cgm-warning-ghost-bg-hover`         | `--color-background-warning-ghost-hover`         | #f96a1f29 | =         |
| `--cgm-warning-ghost-bg-active`        | `--color-background-warning-ghost-active`        | #f96a1f29 | =         |
| `--cgm-warning-ghost-text`             | `--color-text-warning-ghost`                     | #e25507   | =         |
| `--cgm-warning-ghost-text-hover`       | `--color-text-warning-ghost-hover`               | #e25507   | =         |
| `--cgm-warning-ghost-ring`             | `--color-ring-warning-ghost`                     | #000000   | #ffffff   |
| `--cgm-warning-text`                   | `--color-text-warning`                           | #923b0f   | #e25507   |
| `--cgm-info-solid-bg`                  | `--color-background-info-solid`                  | #0285ff   | =         |
| `--cgm-info-solid-bg-hover`            | `--color-background-info-solid-hover`            | #0169cc   | =         |
| `--cgm-info-solid-bg-active`           | `--color-background-info-solid-active`           | #0169cc   | =         |
| `--cgm-info-solid-text`                | `--color-text-info-solid`                        | #ffffff   | =         |
| `--cgm-info-solid-ring`                | `--color-ring-info-solid`                        | #000000   | #ffffff   |
| `--cgm-info-soft-bg`                   | `--color-background-info-soft-alpha`             | #0083ff21 | =         |
| `--cgm-info-soft-bg-hover`             | `--color-background-info-soft-alpha-hover`       | #0483ff40 | =         |
| `--cgm-info-soft-bg-active`            | `--color-background-info-soft-alpha-active`      | #0483ff40 | =         |
| `--cgm-info-soft-text`                 | `--color-text-info-soft-alpha`                   | #004f99   | #339cff   |
| `--cgm-info-soft-ring`                 | `--color-ring-info-soft`                         | #000000   | #ffffff   |
| `--cgm-info-outline-border`            | `--color-border-info-outline`                    | #0169cc   | =         |
| `--cgm-info-outline-border-hover`      | `--color-border-info-outline-hover`              | #0169cc   | =         |
| `--cgm-info-outline-bg-hover`          | `--color-background-info-outline-hover`          | #0080ff0a | =         |
| `--cgm-info-outline-bg-active`         | `--color-background-info-outline-active`         | #0080ff0a | =         |
| `--cgm-info-outline-text`              | `--color-text-info-outline`                      | #0169cc   | =         |
| `--cgm-info-outline-text-hover`        | `--color-text-info-outline-hover`                | #0169cc   | =         |
| `--cgm-info-outline-ring`              | `--color-ring-info-outline`                      | #000000   | #ffffff   |
| `--cgm-info-ghost-bg-hover`            | `--color-background-info-ghost-hover`            | #0083ff21 | =         |
| `--cgm-info-ghost-bg-active`           | `--color-background-info-ghost-active`           | #0083ff21 | =         |
| `--cgm-info-ghost-text`                | `--color-text-info-ghost`                        | #0169cc   | #66b5ff   |
| `--cgm-info-ghost-text-hover`          | `--color-text-info-ghost-hover`                  | #0169cc   | #66b5ff   |
| `--cgm-info-ghost-ring`                | `--color-ring-info-ghost`                        | #000000   | #ffffff   |
| `--cgm-info-text`                      | `--color-text-info`                              | #0169cc   | #66b5ff   |
| `--cgm-discovery-solid-bg`             | `--color-background-discovery-solid`             | #924ff7   | =         |
| `--cgm-discovery-solid-bg-hover`       | `--color-background-discovery-solid-hover`       | #8046d9   | =         |
| `--cgm-discovery-solid-bg-active`      | `--color-background-discovery-solid-active`      | #8046d9   | =         |
| `--cgm-discovery-solid-text`           | `--color-text-discovery-solid`                   | #ffffff   | =         |
| `--cgm-discovery-solid-ring`           | `--color-ring-discovery-solid`                   | #000000   | #ffffff   |
| `--cgm-discovery-soft-bg`              | `--color-background-discovery-soft-alpha`        | #9451f826 | =         |
| `--cgm-discovery-soft-bg-hover`        | `--color-background-discovery-soft-alpha-hover`  | #934ff847 | =         |
| `--cgm-discovery-soft-bg-active`       | `--color-background-discovery-soft-alpha-active` | #934ff847 | =         |
| `--cgm-discovery-soft-text`            | `--color-text-discovery-soft-alpha`              | #6b3ab4   | #be95fa   |
| `--cgm-discovery-soft-ring`            | `--color-ring-discovery-soft`                    | #000000   | #ffffff   |
| `--cgm-discovery-outline-border`       | `--color-border-discovery-outline`               | #8046d9   | =         |
| `--cgm-discovery-outline-border-hover` | `--color-border-discovery-outline-hover`         | #8046d9   | =         |
| `--cgm-discovery-outline-bg-hover`     | `--color-background-discovery-outline-hover`     | #9955ff0f | =         |
| `--cgm-discovery-outline-bg-active`    | `--color-background-discovery-outline-active`    | #9955ff0f | =         |
| `--cgm-discovery-outline-text`         | `--color-text-discovery-outline`                 | #8046d9   | #924ff7   |
| `--cgm-discovery-outline-text-hover`   | `--color-text-discovery-outline-hover`           | #8046d9   | #924ff7   |
| `--cgm-discovery-outline-ring`         | `--color-ring-discovery-outline`                 | #000000   | #ffffff   |
| `--cgm-discovery-ghost-bg-hover`       | `--color-background-discovery-ghost-hover`       | #9451f826 | =         |
| `--cgm-discovery-ghost-bg-active`      | `--color-background-discovery-ghost-active`      | #9451f826 | =         |
| `--cgm-discovery-ghost-text`           | `--color-text-discovery-ghost`                   | #8046d9   | =         |
| `--cgm-discovery-ghost-text-hover`     | `--color-text-discovery-ghost-hover`             | #8046d9   | =         |
| `--cgm-discovery-ghost-ring`           | `--color-ring-discovery-ghost`                   | #000000   | #ffffff   |
| `--cgm-discovery-text`                 | `--color-text-discovery`                         | #532d8d   | #8046d9   |
| `--cgm-caution-solid-bg`               | `--color-background-caution-solid`               | #ba8e00   | =         |
| `--cgm-caution-solid-bg-hover`         | `--color-background-caution-solid-hover`         | #916f00   | =         |
| `--cgm-caution-solid-bg-active`        | `--color-background-caution-solid-active`        | #916f00   | =         |
| `--cgm-caution-solid-text`             | `--color-text-caution-solid`                     | #ffffff   | =         |
| `--cgm-caution-solid-ring`             | `--color-ring-caution-solid`                     | #000000   | #ffffff   |
| `--cgm-caution-soft-bg`                | `--color-background-caution-soft-alpha`          | #ffc30026 | =         |
| `--cgm-caution-soft-bg-hover`          | `--color-background-caution-soft-alpha-hover`    | #ffc40045 | =         |
| `--cgm-caution-soft-bg-active`         | `--color-background-caution-soft-alpha-active`   | #ffc40045 | =         |
| `--cgm-caution-soft-text`              | `--color-text-caution-soft-alpha`                | #6e5400   | #ffc300   |
| `--cgm-caution-soft-ring`              | `--color-ring-caution-soft`                      | #000000   | #ffffff   |
| `--cgm-caution-outline-border`         | `--color-border-caution-outline`                 | #916f00   | =         |
| `--cgm-caution-outline-border-hover`   | `--color-border-caution-outline-hover`           | #916f00   | =         |
| `--cgm-caution-outline-bg-hover`       | `--color-background-caution-outline-hover`       | #ffbf0014 | =         |
| `--cgm-caution-outline-bg-active`      | `--color-background-caution-outline-active`      | #ffbf0014 | =         |
| `--cgm-caution-outline-text`           | `--color-text-caution-outline`                   | #916f00   | =         |
| `--cgm-caution-outline-text-hover`     | `--color-text-caution-outline-hover`             | #916f00   | =         |
| `--cgm-caution-outline-ring`           | `--color-ring-caution-outline`                   | #000000   | #ffffff   |
| `--cgm-caution-ghost-bg-hover`         | `--color-background-caution-ghost-hover`         | #ffc30026 | =         |
| `--cgm-caution-ghost-bg-active`        | `--color-background-caution-ghost-active`        | #ffc30026 | =         |
| `--cgm-caution-ghost-text`             | `--color-text-caution-ghost`                     | #916f00   | =         |
| `--cgm-caution-ghost-text-hover`       | `--color-text-caution-ghost-hover`               | #916f00   | =         |
| `--cgm-caution-ghost-ring`             | `--color-ring-caution-ghost`                     | #000000   | #ffffff   |
| `--cgm-caution-text`                   | `--color-text-caution`                           | #916f00   | #e0ac00   |

## Typographie, espacements, rayons, contrôles

| Jeton                          | Codex                                                  | Clair                                                                                  | Sombre |
| ------------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------ |
| `--cgm-font-sans`              | `--font-sans`                                          | -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif                              | =      |
| `--cgm-font-mono`              | `--font-mono`                                          | ui-monospace, SFMono-Regular, "SF Mono", menlo, consolas, "Liberation Mono", monospace | =      |
| `--cgm-font-weight-normal`     | `--font-ui-weight`                                     | 430                                                                                    | =      |
| `--cgm-font-weight-regular`    | `--font-weight-normal`                                 | 400 (boutons, descriptions ; mesuré le 2026-12-11)                                     | =      |
| `--cgm-font-weight-medium`     | `--font-weight-medium`                                 | 500                                                                                    | =      |
| `--cgm-font-weight-semibold`   | `--font-weight-semibold`                               | 600                                                                                    | =      |
| `--cgm-text-xs`                | `--text-xs`                                            | 12px                                                                                   | =      |
| `--cgm-text-sm`                | `--text-sm`                                            | 13px                                                                                   | =      |
| `--cgm-text-base`              | `--text-base`                                          | 14px                                                                                   | =      |
| `--cgm-text-lg`                | `--text-lg`                                            | 16px                                                                                   | =      |
| `--cgm-heading-sm`             | `--text-heading-sm`                                    | 18px                                                                                   | =      |
| `--cgm-heading-md`             | `--text-heading-md`                                    | 20px                                                                                   | =      |
| `--cgm-heading-lg`             | `--text-heading-lg`                                    | 24px                                                                                   | =      |
| `--cgm-leading-xs`             | `--text-xs--line-height`                               | calc(1 / .75)                                                                          | =      |
| `--cgm-leading-sm`             | `--text-sm--line-height`                               | calc(1.25 / .875)                                                                      | =      |
| `--cgm-leading-base`           | `--text-base--line-height`                             | calc(1.5 / 1)                                                                          | =      |
| `--cgm-leading-lg`             | `--text-lg--line-height`                               | calc(1.75 / 1.125)                                                                     | =      |
| `--cgm-space`                  | `--spacing`                                            | 4px                                                                                    | =      |
| `--cgm-radius-xs`              | `--radius-xs`                                          | 4px                                                                                    | =      |
| `--cgm-radius-sm`              | `--radius-sm`                                          | 6px                                                                                    | =      |
| `--cgm-radius-md`              | `--radius-md`                                          | 8px                                                                                    | =      |
| `--cgm-radius-lg`              | `--radius-lg`                                          | 10px                                                                                   | =      |
| `--cgm-radius-xl`              | `--radius-xl`                                          | 12px                                                                                   | =      |
| `--cgm-radius-2xl`             | `--radius-2xl`                                         | 16px                                                                                   | =      |
| `--cgm-radius-full`            | `--radius-full`                                        | 9999px                                                                                 | =      |
| `--cgm-corner-shape`           | `--codex-corner-shape`                                 | round                                                                                  | =      |
| `--cgm-control-size-4xs`       | `--control-size-4xs`                                   | 20px                                                                                   | =      |
| `--cgm-control-size-3xs`       | `--control-size-3xs`                                   | 22px                                                                                   | =      |
| `--cgm-control-size-2xs`       | `--control-size-2xs`                                   | 24px                                                                                   | =      |
| `--cgm-control-size-xs`        | `--control-size-xs`                                    | 26px                                                                                   | =      |
| `--cgm-control-size-sm`        | `--control-size-sm`                                    | 28px                                                                                   | =      |
| `--cgm-control-size-md`        | `--control-size-md`                                    | 32px                                                                                   | =      |
| `--cgm-control-size-lg`        | `--control-size-lg`                                    | 36px                                                                                   | =      |
| `--cgm-control-size-xl`        | `--control-size-xl`                                    | 40px                                                                                   | =      |
| `--cgm-control-size-2xl`       | `--control-size-2xl`                                   | 44px                                                                                   | =      |
| `--cgm-control-size-3xl`       | `--control-size-3xl`                                   | 48px                                                                                   | =      |
| `--cgm-control-gutter-2xs`     | `--control-gutter-2xs`                                 | 6px                                                                                    | =      |
| `--cgm-control-gutter-xs`      | `--control-gutter-xs`                                  | 8px                                                                                    | =      |
| `--cgm-control-gutter-sm`      | `--control-gutter-sm`                                  | 10px                                                                                   | =      |
| `--cgm-control-gutter-md`      | `--control-gutter-md`                                  | 12px                                                                                   | =      |
| `--cgm-control-gutter-lg`      | `--control-gutter-lg`                                  | 14px                                                                                   | =      |
| `--cgm-control-gutter-xl`      | `--control-gutter-xl`                                  | 16px                                                                                   | =      |
| `--cgm-control-icon-xs`        | `--control-icon-size-xs`                               | 14px                                                                                   | =      |
| `--cgm-control-icon-sm`        | `--control-icon-size-sm`                               | 16px                                                                                   | =      |
| `--cgm-control-icon-md`        | `--control-icon-size-md`                               | 18px                                                                                   | =      |
| `--cgm-control-icon-lg`        | `--control-icon-size-lg`                               | 20px                                                                                   | =      |
| `--cgm-control-icon-xl`        | `--control-icon-size-xl`                               | 22px                                                                                   | =      |
| `--cgm-control-icon-2xl`       | `--control-icon-size-2xl`                              | 24px                                                                                   | =      |
| `--cgm-control-radius-sm`      | `--control-radius-sm`                                  | 6px                                                                                    | =      |
| `--cgm-control-radius-md`      | `--control-radius-md`                                  | 8px                                                                                    | =      |
| `--cgm-control-radius-lg`      | `--control-radius-lg`                                  | 10px                                                                                   | =      |
| `--cgm-control-radius-xl`      | `--control-radius-xl`                                  | 12px                                                                                   | =      |
| `--cgm-control-font-sm`        | `--control-font-size-sm`                               | 12px                                                                                   | =      |
| `--cgm-control-font-md`        | `--control-font-size-md`                               | 13px                                                                                   | =      |
| `--cgm-control-font-lg`        | `--control-font-size-lg`                               | 14px                                                                                   | =      |
| `--cgm-toolbar-radius`         | `--radius-button-toolbar`                              | 10px                                                                                   | =      |
| `--cgm-menu-radius`            | `--menu-radius`                                        | 16px                                                                                   | =      |
| `--cgm-menu-item-radius`       | `--menu-item-radius`                                   | 12px                                                                                   | =      |
| `--cgm-menu-padding`           | `var(--app-menu-gutter, var(--spacing))`               | 4px                                                                                    | =      |
| `--cgm-menu-item-padding`      | `calc(var(--spacing) * 1.25) calc(var(--spacing) * 2)` | 5px 8px                                                                                | =      |
| `--cgm-menu-item-gap`          | `--menu-item-gap`                                      | 6px                                                                                    | =      |
| `--cgm-menu-blur`              | `none` (menus opaques)                                 | none                                                                                   | =      |
| `--cgm-tooltip-radius`         | `--tooltip-border-radius`                              | 16px                                                                                   | =      |
| `--cgm-tooltip-font-size`      | `--tooltip-font-size`                                  | 13px                                                                                   | =      |
| `--cgm-tooltip-padding-block`  | `--tooltip-padding-block`                              | 5px                                                                                    | =      |
| `--cgm-tooltip-padding-inline` | `--tooltip-padding-inline`                             | 12px                                                                                   | =      |
| `--cgm-popover-radius`         | `--popover-radius`                                     | 12px                                                                                   | =      |
| `--cgm-dialog-radius`          | `--dialog-radius`                                      | 12px                                                                                   | =      |

## Ombres et mouvement

| Jeton                          | Codex                                                   | Clair                                                                                                                     | Sombre                                                                                                                            |
| ------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `--cgm-shadow-sm`              | `--shadow-sm`                                           | rgba(0, 0, 0, 0.08) 0px 1px 2px -1px                                                                                      | =                                                                                                                                 |
| `--cgm-shadow-md`              | `--shadow-md`                                           | rgba(0, 0, 0, 0.08) 0px 2px 4px -1px                                                                                      | =                                                                                                                                 |
| `--cgm-shadow-lg`              | `--shadow-lg`                                           | rgba(0, 0, 0, 0.1) 0px 4px 8px -2px                                                                                       | =                                                                                                                                 |
| `--cgm-shadow-xl`              | `--shadow-xl`                                           | rgba(0, 0, 0, 0.12) 0px 8px 16px -4px                                                                                     | =                                                                                                                                 |
| `--cgm-shadow-hairline`        | `--shadow-hairline`                                     | rgba(0, 0, 0, 0.1) 0px 0px 0px 0.5px                                                                                      | =                                                                                                                                 |
| `--cgm-shadow-overlay`         | `--menu-box-shadow`                                     | rgba(26, 28, 31, 0.08) 0px 0px 0px 0.5px, rgba(26, 28, 31, 0.08) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.12) 0px 8px 16px -4px | rgba(255, 255, 255, 0.082) 0px 0px 0px 0.5px, rgba(255, 255, 255, 0.082) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.12) 0px 8px 16px -4px |
| `--cgm-shadow-menu`            | anneau `--color-border-overlay` + `0 4px 8px -2px` 10 % | rgba(26, 28, 31, 0.08) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.1) 0px 4px 8px -2px                                             | rgba(255, 255, 255, 0.08) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.1) 0px 4px 8px -2px                                                  |
| `--cgm-shadow-tooltip`         | `--tooltip-box-shadow`                                  | rgba(15, 23, 42, 0.2) 0px 8px 18px 0px                                                                                    | =                                                                                                                                 |
| `--cgm-shadow-card`            | `--shadow-card`                                         | rgba(0, 0, 0, 0.05) 0px 4px 16px 0px                                                                                      | =                                                                                                                                 |
| `--cgm-shadow-dialog`          | `--shadow-xl-spread`                                    | rgba(26, 28, 31, 0.08) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.12) 0px 8px 16px -4px                                           | rgba(255, 255, 255, 0.082) 0px 0px 0px 0.5px, rgba(0, 0, 0, 0.12) 0px 8px 16px -4px                                               |
| `--cgm-shadow-segmented-thumb` | `--segmented-control-thumb-shadow`                      | rgba(0, 0, 0, 0.2) 0px 1px 4px -1px                                                                                       | =                                                                                                                                 |
| `--cgm-shadow-switch-thumb`    | `--switch-thumb-shadow`                                 | rgba(0, 0, 0, 0.2) 0px 1px 2px 0px                                                                                        | =                                                                                                                                 |
| `--cgm-duration-fast`          | `--transition-duration-basic`                           | 0.15s                                                                                                                     | =                                                                                                                                 |
| `--cgm-duration-moderate`      | `--transition-duration-moderate`                        | 0.2s                                                                                                                      | =                                                                                                                                 |
| `--cgm-duration-slow`          | `--transition-duration-relaxed`                         | 0.3s                                                                                                                      | =                                                                                                                                 |
| `--cgm-ease-basic`             | `--transition-ease-basic`                               | ease                                                                                                                      | =                                                                                                                                 |
| `--cgm-ease-out`               | `--ease-out`                                            | cubic-bezier(0, 0, 0.2, 1)                                                                                                | =                                                                                                                                 |
| `--cgm-ease-enter`             | `--cubic-enter`                                         | cubic-bezier(0.19, 1, 0.22, 1)                                                                                            | =                                                                                                                                 |
| `--cgm-ease-exit`              | `--cubic-exit`                                          | cubic-bezier(0.8, 0, 0.4, 1)                                                                                              | =                                                                                                                                 |
| `--cgm-ease-move`              | `--cubic-move`                                          | cubic-bezier(0.65, 0, 0.35, 1)                                                                                            | =                                                                                                                                 |
