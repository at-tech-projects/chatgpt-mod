# ADR 0036 · Contrôle local sur macOS

- Statut expérimental, essayé le 13 décembre 2026 sur Apple Silicon avec Desktop `26.1209.22210` (build `38863`)
- Complète les ADR [0028](0028-controle-local.md) et [0033](0033-portabilite-desktop.md)

## Contexte

Le contrôle local d’une conversation repose sur un hook `PreToolUse` déclaré dans les options du fil. Jusqu’ici, la commande du hook était un script PowerShell et l’adaptateur ne l’activait que si la fenêtre annonçait `Win32`. Sur Mac, Orchestrator suivait les tickets mais ne pouvait lancer aucun agent.

L’essai du CLI `0.177.4` sous macOS a montré que le moteur exécute la commande d’un hook avec `zsh -c`, sans shell de connexion. L’entrée JSON est identique à celle de Windows. La clé du hook devient `/<session-flags>/config.toml:pre_tool_use:0:0`. L’empreinte de confiance se calcule sur la commande, comme sous Windows.

## Décision

Le profil exact `26.1209.22210` choisit la garde de la plateforme de la fenêtre. `Win32` donne la garde Windows, inchangée à l’octet près. `MacIntel` donne la garde macOS. Electron annonce `MacIntel` aussi sur Apple Silicon. Toute autre plateforme, l’absence de fenêtre ou un profil de repli ne donnent aucune garde. Les opérations facultatives `createGuarded`, `createGuardedAt`, `resumeGuarded` et les tours en worktree restent alors absentes.

La garde est un objet unique par plateforme dans [la configuration](../../packages/codex-adapter/src/sessions/guard-config.ts). Il contient la commande, la clé, l’empreinte, la forme d’un dossier local admis pour un nouveau parent et la comparaison de dossiers. Les comparaisons Windows ignorent la casse et le séparateur. Les comparaisons macOS sont exactes. L’adaptateur transmet cet objet de la sélection du profil jusqu’à la création, à la reprise et à la vérification `hooks/list`. Une fenêtre macOS refuse le hook Windows et inversement.

La commande macOS lance `/usr/bin/osascript -l JavaScript`, présent sur tout macOS sans installation. Le script JavaScript for Automation tient dans un seul argument entre apostrophes, sans autre apostrophe ni barre oblique inverse. Le [test local](../../packages/codex-adapter/test/sessions/macos-guard.test.ts) vérifie sa transmission avec zsh et bash. La transmission par sh et fish reste à vérifier. Le script lit le JSON sur l’entrée standard et n’exécute rien de son contenu. Les règles sont celles de Windows.

- Le parent assure [la discussion et le routage](0037-session-racine-et-routage.md). Pour ses appels d’outils locaux, le hook autorise uniquement `spawn_agent` avec le seul champ `message` égal au message fixe.
- Un enfant doit porter un `agent_id` distinct de la session. Son dossier doit être exactement `$HOME/.codex/worktrees/<32 caractères hexadécimaux>/<nom>`. Il ne peut pas déléguer à son tour.
- Toute autre entrée, un JSON invalide ou un appel distant sont refusés avec le motif `codex-mod-delegation-only`.

Le chemin de l’enfant est comparé à `HOME` sans tenir compte des liens. Le gestionnaire de worktrees et le CLI emploient le chemin canonique. Un `HOME` qui traverse un lien symbolique donne donc un refus, sans risque d’ouverture.

## Vérification

Le [scénario live](../../packages/codex-adapter/test/sessions/live/guard.ts) passe désormais sur macOS avec le CLI du PATH, un profil jetable et un fournisseur simulé sur la boucle locale. Le parent est refusé pour une écriture, une modification `apply_patch` et une délégation non prévue. L’enfant lit, écrit et modifie dans sa copie. Son écriture hors de la copie est refusée par le bac à sable du système. La reprise explicite à froid réinstalle la garde et une reprise ordinaire reste bloquée. [Les tests unitaires](../../packages/codex-adapter/test/sessions/macos-guard.test.ts) couvrent la déclaration, le refus croisé des gardes, les dossiers admis et la table de décision du hook exécutée par `zsh` et `bash`.

Le CLI `0.177.1` intégré à la Desktop expose aussi l’outil `exec` du mode code, qui appelle d’autres outils depuis JavaScript. Un essai avec `features.code_mode = true` a montré que le hook reçoit chaque outil imbriqué sous son propre nom. Un `exec_command` imbriqué du parent est refusé et un `spawn_agent` imbriqué avec un autre message aussi. Dans la Desktop, le modèle de coordination a créé l’enfant par ce chemin, avec le message fixe.

Un essai complet a eu lieu dans la copie de développement connectée, sur un dépôt de démonstration. Le ticket « Convertir les accents dans slugify » est allé de l’écran Nouveau chat jusqu’à la revue terminée avec le modèle réel. Le commit de la branche du ticket ajoute la normalisation et trois tests, et la copie principale est restée intacte. Le [guide d’exploitation](../specs/parent-hooks.md#essai-sur-macos) détaille ce parcours.

L’essai a révélé deux défauts hors de la garde, corrigés en même temps.

- Au chargement de la page, `project/list` et `thread/list` échouaient tant qu’aucun chat n’était monté. L’identité de projet d’un fil sans `projectId` passait alors du dossier à l’identifiant du projet selon le moment, ce qui bloquait le suivi. L’espace de travail réessaie désormais son premier chargement, et `Sessions.read` attend ce chargement au plus cinq secondes ([spécification](../specs/sessions.md)).
- La saisie d’une commande n’était attestée que pour le format PowerShell. Le testeur ne pouvait donc pas prouver `bun test` sous macOS. L’adaptateur reconnaît aussi `/bin/zsh -lc '…'` avec les mêmes exigences ([preuve d’exécution](../specs/command-evidence.md)).

## Conséquences

La garde macOS ne fournit pas plus de garanties que celle de Windows. Les limites de l’ADR 0028 restent valables, et le statut `protected` reste indisponible. Une mise à jour du CLI qui changerait le calcul de l’empreinte, la clé ou le shell utilisé ferait échouer la vérification `hooks/list`. Le parcours encadré serait alors bloqué, sans repli. Tout changement de la commande exige de recalculer l’empreinte avec le CLI et de rejouer le scénario live sur les deux plateformes.
