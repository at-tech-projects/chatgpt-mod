# Qualifier un build de Codex

Une copie installée, un profil reconnu et une capacité démontrée sont trois résultats distincts. Cette page indique ce qu’établit chaque test et comment lire le verdict de la fenêtre. La qualification stricte disponible sous Windows porte uniquement sur les contrôles énumérés par le patcher. Aucun verdict global équivalent n’est exposé par la CLI macOS.

## Choisir le contrôle selon la plateforme

| Contrôle                              | Plateforme et preuve                                                                                                                                                                                    | Limite                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run check` et `bun run test:e2e` | Contrats locaux sur fixtures et doubles, composants React et [simulateur sans IA](testing-plugins.md).                                                                                                  | Une fixture peut continuer à passer après une modification de l’application officielle.                                                |
| `bun run test:visual`                 | Chromium compare les captures avec les références de la plateforme.                                                                                                                                     | [Thème figé](fidelity.md), sans injection dans la fenêtre desktop.                                                                     |
| `bun run test:live`                   | Sous Windows, patch de l’archive et de l’exécutable du Store en mémoire. Sur Mac, préparation du patch en mémoire et contrôles de `macStatus` sur le bundle source et la copie attendue si elle existe. | Lecture seule, sans démarrage de l’interface.                                                                                          |
| `bun run test:session-live`           | Contrat de session sur le CLI sélectionné, profil temporaire, fournisseur de modèle simulé en boucle locale.                                                                                            | Aucune fenêtre desktop. Le CLI autonome peut différer de celui livré avec l’application.                                               |
| `bun run test:session-store`          | Windows uniquement. Le test copie `codex.exe` depuis le Store, compare l’empreinte et exécute le contrat de session avec ce binaire.                                                                    | Ne qualifie ni le pont Electron ni les interactions du bureau.                                                                         |
| `doctor`                              | Windows. Conformité en fenêtre, plus fidélité sauf `--skip-fidelity`. Après installation d’une nouvelle version, le contrôle automatique se limite à la conformité.                                     | Le mode informatif tolère des preuves manquantes. Le lanceur Windows poursuit le démarrage après une erreur du diagnostic automatique. |

Sous Windows, `bun run check:codex` enchaîne `check`, `test:visual`, `test:live` et `test:session-store` et s’arrête au premier échec. Cette commande ne lance pas `doctor --strict`. Sur Mac, sélectionner les contrôles applicables séparément. Les [scripts du dépôt](../../package.json), le [test Store](../../apps/patcher/test/windows/live.test.ts) et le [test du bundle Mac](../../apps/patcher/test/macos/live.test.ts) délimitent ce périmètre.

## Sélection du profil desktop

L’adaptateur sélectionne le profil à partir de la **version desktop**. Le numéro du paquet Store et le numéro de build macOS servent à identifier la distribution. Le profil `26.1201` reconnaît la famille `26.1201.*`. Le profil `26.1209.22210` exige cette version exacte. Les autres versions utilisent le profil `26.1201` avec `exact: false`, sans les surcharges de `26.1209`. La [sélection testée](../../packages/codex-adapter/test/profiles/profile-selection.test.ts) ne donne la garde locale qu’au build exact `26.1209.22210` dans une fenêtre annonçant `Win32` ou `MacIntel`. Une plateforme ou une version inconnue n’obtient pas cette garde.

## Contrats communs au SDK et à l’adaptateur

Le SDK et l’adaptateur utilisent les mêmes règles internes pour la prise de Nouveau chat et la preuve de création d’un agent. Les entrées `@chatgpt-mod/sdk` et `@chatgpt-mod/sdk/testing` gardent leurs signatures et les plugins existants n’ont aucune migration à effectuer. Le SDK, ses doubles et ses tests s’appuient sur les capacités génériques de l’hôte. Le [test d’isolation](../../tools/devtools/test/isolation.test.ts) vérifie que les plugins et leurs tests restent indépendants des modules internes et que leur bundle reçoit toujours React, Effect, le SDK et le kit UI depuis l’hôte.

- **Nouveau chat.** Une prise active refuse une seconde prise. Un envoi en attente ne transmet pas une seconde soumission. Le brouillon est effacé après acceptation et conservé en cas de refus. Le profil desktop exact `26.1209.22210` fournit l’interception. Les autres profils laissent Codex traiter son envoi. Le [test de prise côté adaptateur](../../packages/codex-adapter/test/composer/new-chat-claim.test.ts) et les [scénarios du simulateur](../../packages/sdk/test/codex-simulator.test.ts) vérifient ces garanties hors ligne.
- **Preuve de création d’un agent.** Pour identifier un enfant, le tour doit présenter une requête reconnue suivie d’un seul appel de création terminé, émis par le parent avec un destinataire unique distinct du parent. Une preuve absente ou ambiguë ne désigne aucun enfant. L’appelant reste chargé de la complétude de l’historique, du statut du tour, de la lecture de l’enfant et des droits d’accès. Les tests de [provisionnement SDK](../../packages/sdk/test/agents/agent-provision.test.ts) et de [reprise dans l’adaptateur](../../packages/codex-adapter/test/sessions/guard-recovery.test.ts) protègent cette interprétation. La disponibilité réelle reste celle du [profil et du moteur de session](session-control.md).

## Périmètre du contrôle implémenté

Le [doctor](../../apps/patcher/src/distributions/windows/copy/doctor.ts) distingue deux décisions. En mode informatif, `ok` reste le résultat historique de conformité et `qualification.ok` indique si toutes les preuves du périmètre contrôlé sont réunies. Avec `strict: true`, `ok` reprend `qualification.ok`. Un écart de fidélité à lui seul peut ainsi faire échouer le mode strict alors que le mode informatif réussit.

Le mode strict exige `attach: true`. Il ne démarre et n’arrête aucun processus. **Le pilote doit avoir vérifié l’isolation de la cible avant tout appel.** Un port de débogage ne prouve pas cette isolation. L’identité Store, les empreintes des binaires et des plugins, l’ordre de démarrage, le confinement et l’autorisation effective de charger les plugins restent à vérifier séparément.

Le [tableau des preuves exigées](../../apps/patcher/src/qualification/qualify.ts) énumère les ancres évaluées, le cœur, le transport, les conversations, la surface agent, les approbations, les onglets, la navigation, les menus, la fenêtre, les raccourcis et le kit. Seules les capacités énumérées sont évaluées. Une capacité absente du tableau reste sans qualification.

- Un profil de repli, un pont absent, des diagnostics incohérents, un rapport hors de l’intervalle de mesure ou un contrôle inconnu bloquent toutes les capacités. Les dates permettent de rejouer une exécution historique dans son intervalle d’origine.
- Chaque contrôle requis doit apparaître une seule fois avec `status: "ok"` et `source: "observed"`. Le rapport distingue absence (`missing`), doublon ou incohérence (`invalid`), omission (`skipped`), dégradation (`degraded`) et panne (`broken`). Une panne locale identifiée bloque la capacité concernée et le verdict global.
- La [fidélité](../../apps/patcher/src/qualification/fidelity.ts) exige la même version et le même profil. La sonde de conformité énumère les références et leurs parties avant les mesures. Chaque paire doit être complète, unique et sans différence en clair et sombre. Une mesure omise ou en écart bloque la fidélité et le kit.
- Le clic sur Mods doit sélectionner l’entrée et ouvrir une seule zone dans le panneau attendu. La sonde attend cet état dans un délai borné. Les [scénarios témoins v1](../../packages/codex-adapter/src/conformance/behavior.ts) vérifient placement, unicité, bouton accessible, effets du clic, retour de la cible, déchargement et ordre des tours A/B/enfant. Le patcher vérifie aussi la trace normalisée. Les preuves `replayed` et `simulated` restent insuffisantes pour une observation dans Codex.

### Témoin d’un chat de test

Le mode strict utilise les vrais services de la fenêtre. La sonde informative n’installe aucun témoin. Exécuter uniquement dans une copie jetable dont on a vérifié le profil, le processus et le port local. Désactiver les plugins qui occupent les cibles à mesurer. La sonde respecte un remplacement de vue préexistant.

1. Activer `plugins["codex-adapter"].config.qualification` dans le `config.json` de la copie puis la recharger. Ce réglage seul ne lance aucun test. La sonde exige un profil exact et la fenêtre principale.
2. Préparer deux conversations racines locales, un projet listé et un seul enfant direct de la conversation A. Le pilote conserve les identifiants synthétiques. Pour fixer explicitement la cible du test, renseigner `qualificationChatId` et éventuellement `qualificationMessageId` dans la même configuration avant le chargement. Sans identifiant de message, la sonde choisit la première réponse visible du chat prévu avant de monter le composant.
3. Afficher A et vérifier son identité. Appeler `await globalThis.__chatgptMod.probe("routing.start")` dans la page de test. Vérifier le retour `true`. Ce contrôle lie les deux racines et l’enfant par lecture du serveur. Aucun tour n’est envoyé par la sonde.
4. Le pilote lance un tour de A, affiche B puis lance successivement un second tour de A, un tour de B et un tour de l’enfant. Attendre la fin de chaque tour. Revenir sur A. Lancer dans les deux minutes `bun run codex-mod doctor --strict --attach --port <port>` avec le même `CHATGPT_MOD_HOME`. La sonde consomme le relevé une seule fois et compare les identifiants aux historiques du serveur. Une cinquième notification est conservée pour détecter les doublons.
5. Les actions React temporaires et la restauration sont mesurées avant la navigation vers l’accueil et les réglages. Le rapport sépare les mesures absentes, les erreurs et les écarts de rendu. Vérifier aussi le code de sortie. Une mesure partielle ne qualifie pas le build.

La [trace sérialisée](../../packages/codex-adapter/src/conformance/behavior.ts) contient uniquement des alias, compteurs et états. Les identifiants de conversation et le contenu du chat restent dans la fenêtre. Les numéros des tours sont attribués à partir des deux derniers tours de A, du dernier de B et du dernier de l’enfant. Une réception hors ordre, une autre origine, un doublon ou une cible différente produisent une contradiction.

Chaque section est facultative et indépendante du témoin `header`. Pour qualifier les trois capacités à partir des mesures de la sonde, le rapport doit contenir `source: "observed"`, `testChat: "A"` et les mesures suivantes.

| Capacité et contrôle                         | Section et observations attendues                                                                                                                                                                                                                                            |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `message.actions` · `anchor.message.actions` | `message` indique `chat: "A"`, `id: "M"`, un seul hôte (`hosts: 1`), les effets cumulés sur ce message avant et après le clic (`actions: [0, 1]`) et aucun hôte après déchargement (`remaining: 0`).                                                                         |
| `session.agent` · `behavior.session.agent`   | `agent` indique `chat: "A"`. Sur ce même chat, avant, pendant et après le remplacement, compter les vues du témoin (`views: [0, 1, 0]`) et relever la visibilité de la surface native (`nativeVisible: [true, false, true]`).                                                |
| `conversation` · `behavior.chat.routing`     | `turns` contient dans l’ordre les quadruplets `{ chat, turn, active, origin }` correspondant à `A/1/true/user`, `A/2/false/user` (événement tardif), `B/3/true/user`, `child/4/false/auxiliary`. Les contrôles `chat.active`, `chat.listed` et `chat.origin` restent requis. |

Omettre une section non observée. Sans cible identifiée, sans section ou avec le seul début conforme d’une séquence, la sonde indique `skipped`. Une contradiction produit `broken`. Une structure invalide ou un champ supplémentaire entraîne le rejet du témoin entier avant archivage. Le patcher vérifie aussi la trace de chaque capacité et sa provenance. Un chat seul ne démontre pas le routage entre conversations. L’authenticité des mesures et l’isolation restent à établir par le pilote.

### Rejeu hors ligne

Depuis la racine du dépôt, ces tests utilisent Happy DOM, des événements synthétiques et un faux service `AppProbe` avec des répertoires temporaires.

```powershell
bun test --parallel packages/codex-adapter/test/conformance/qualification.test.tsx apps/patcher/test/qualification.test.ts
```

Le [test de l’adaptateur](../../packages/codex-adapter/test/conformance/qualification.test.tsx) déplace et duplique l’hôte, neutralise un clic et attribue à B un événement tardif de A. Le [test du patcher](../../apps/patcher/test/qualification.test.ts) ignore un contrôle obligatoire, retire chaque preuve à tour de rôle et confronte les verdicts à des traces contradictoires. Ces mutations ne changent aucune référence PNG.

Le mode strict conserve chaque exécution dans `reports/<version>/run-<id>/`. Le mode informatif garde les chemins historiques sous `reports/<version>/`. Lire les motifs communs dans `qualification.json` (`blockers`), puis les preuves requises et les écarts dans `capabilities[].required` et `capabilities[].issues`. Le fichier `summary.md` rassemble les diagnostics lisibles.

Pour recalculer une qualification stricte, fournir à `qualify({ conformance, fidelity, diagnostics, startedAt, finishedAt })` les champs `report` et `diagnostics` de `conformance.json`, le contenu de `fidelity.json` (ou `null` si la sonde a été omise) et les deux dates ISO de `qualification.json`. Le rejeu contrôle la cohérence des fichiers fournis. Leur authenticité et leur rattachement au candidat restent à établir par le pilote.

## Ce qui reste à qualifier

Le rapport strict ne commande pas le chargement des plugins. La [fixture anonymisée](../../packages/codex-adapter/test/fixtures/26-1209/witness.json) permet de rejouer des observations du build concerné. Un rejeu ne constitue pas une nouvelle observation sur un autre build ou sur macOS.

Pour étendre la qualification, identifier précisément la distribution, le profil, la révision du cœur et les bundles mesurés. Comparer ensuite, sur données synthétiques, la même scène native du build de référence, la scène native du candidat et la scène avec extension. Vérifier placement, focus, effets du clic, portée des événements et restauration après déchargement. Déplacer une ancre, neutraliser un clic ou injecter un événement dans le mauvais chat sur fixture doit produire l’échec attendu.

L’isolation du profil reste un préalable aux essais. En particulier, la [garde Windows](../adr/0024-config-codex-partagee.md) répare le fichier partagé après écriture. Observer sa valeur finale ne suffit pas à exclure une lecture concurrente. L’authenticité du build, la sûreté du profil, les performances, les parcours non mesurés et les capacités propres aux distributions demandent leurs propres preuves. Une nouvelle référence visuelle doit être examinée avant de servir aux comparaisons suivantes.
