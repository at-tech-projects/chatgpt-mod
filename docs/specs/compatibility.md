# Spec — Qualifier chaque mise à jour de Codex

État et cible du 12 décembre 2026. La [spec de fidélité](fidelity.md) décrit les contrôles existants. Cette proposition définit quand une version peut recevoir des plugins et comment prouver que les contrôles détectent une panne.

**Objectif mesurable** — chaque capacité publique a un scénario positif, un scénario de panne et une vérification de nettoyage. Une capacité requise sans preuve reste indisponible. Aucun ensemble fini de captures ne peut exclure toute régression, notamment sur un parcours inédit, une variante distante ou une panne intermittente.

## Après une mise à jour du Store

Lancer `bun run check:codex` depuis la racine du dépôt. La commande enchaîne `check`, `test:visual`, `test:live` et `test:session-store`. Elle s’arrête au premier échec. La comparaison des captures utilise les références du dépôt et n’enregistre aucune nouvelle référence. Le CLI autonome a sa propre commande `bun run test:session-live`, car son numéro de version peut différer.

Le [simulateur de plugins](testing-plugins.md) permet aussi de rejouer `bun run test:e2e` sans Codex ni IA. Les [scénarios d’Orchestrator](orchestrator/testing.md) distinguent la simulation des capacités réellement disponibles dans les clients officiels.

Un résultat vert couvre les contrats et les scénarios ci-dessous. La qualification de la fenêtre Electron requiert en plus une copie de test isolée et les observations de `doctor --strict --attach`.

## Contrats communs au SDK et à l’adaptateur

Le SDK et l’adaptateur utilisent les mêmes règles internes pour la prise de Nouveau chat et la preuve de création d’un agent. Les entrées `@chatgpt-mod/sdk` et `@chatgpt-mod/sdk/testing` gardent leurs signatures et les plugins existants n’ont aucune migration à effectuer. Le SDK, ses doubles et ses tests s’appuient sur les capacités génériques de l’hôte. Le [test d’isolation](../../tools/devtools/test/isolation.test.ts) vérifie que les plugins et leurs tests restent indépendants des modules internes et que leur bundle reçoit toujours React, Effect, le SDK et le kit UI depuis l’hôte.

- **Nouveau chat.** Une prise active refuse une seconde prise. Un envoi en attente ne transmet pas une seconde soumission. Le brouillon est effacé après acceptation et conservé en cas de refus. Le profil desktop exact `26.1209.22210` fournit l’interception. Les autres profils laissent Codex traiter son envoi. Le [test de prise côté adaptateur](../../packages/codex-adapter/test/composer/new-chat-claim.test.ts) et les [scénarios du simulateur](../../packages/sdk/test/codex-simulator.test.ts) vérifient ces garanties hors ligne.
- **Preuve de création d’un agent.** Pour identifier un enfant, le tour doit présenter une requête reconnue suivie d’un seul appel de création terminé, émis par le parent avec un destinataire unique distinct du parent. Une preuve absente ou ambiguë ne désigne aucun enfant. L’appelant reste chargé de la complétude de l’historique, du statut du tour, de la lecture de l’enfant et des droits d’accès. Les tests de [provisionnement SDK](../../packages/sdk/test/agents/agent-provision.test.ts) et de [reprise dans l’adaptateur](../../packages/codex-adapter/test/sessions/guard-recovery.test.ts) protègent cette interprétation. La disponibilité réelle reste celle du [profil et du moteur de session](session-control.md).

## Point de départ vérifié le 12 décembre 2026

| Contrôle actuel              | Ce qu’il établit                                                                                                                                                                                      | Angle mort                                                                                                                                                                    |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run check`              | Tests du chargeur, contrats de l’adaptateur sur fixtures, événements, composants et plugins. Le cycle de l’en-tête des projets vérifie position, unicité, nouveau rendu, déchargement et réactivation | Les fixtures n’évoluent pas quand le Store change                                                                                                                             |
| `bun run test:visual`        | 17 comparaisons PNG de la galerie et 4 du pilote sur le thème figé `26.1201.41126`                                                                                                                    | Suite distincte de `check`, sans la fenêtre de Codex ni injection réelle                                                                                                      |
| `bun run test:live`          | Patch en mémoire réussi sur le paquet Store `26.1209.2770.0`                                                                                                                                          | Aucun lancement, aucun test du rendu, du chargement ou des interactions                                                                                                       |
| `bun run test:session-live`  | Démarre le CLI dans un profil temporaire. Vérifie des tours, la file, l’objectif, une revue, la consommation et la délégation à un sous-agent créé par Codex                                          | Modèle simulé en boucle locale. Ne prouve ni le rendu desktop ni le comportement d’un modèle distant                                                                          |
| `bun run test:session-store` | Même contrat sur une copie vérifiée du CLI fourni par le Store. Le scénario passe sur la version `0.177.1`                                                                                            | Ne charge ni la fenêtre Electron, ni son pont, ni les plugins installés                                                                                                       |
| `doctor` automatique         | Quand `install` ou `launch` installe un nouveau build, contrôle du profil, des ancres, du pont et d’une partie du trafic                                                                              | Fidélité désactivée. Le lancement continue après un échec. La simple mise à jour du Store ne lance aucun test                                                                 |
| `doctor` complet             | Comparaison des styles du kit avec des éléments réels et contrôles sur accueil et paramètres                                                                                                          | Le verdict informatif vient de la conformité seule. Les actions de message, la surface agent et le routage exigent un témoin. Les approbations dépendent des requêtes reçues. |

Le paquet Store `26.1209.2770.0` contient Desktop `26.1209.22210`. Le [profil exact](../../packages/codex-adapter/src/profiles/26-1209/index.ts) a été exercé sur une copie isolée avec deux chats, un enfant natif, un projet local et un fournisseur de modèle simulé sur la boucle locale. Il coexiste avec le profil `26.1201.*`. Les autres versions utilisent le profil de repli, sans remplacement de la zone agent.

Les rapports de conformité nomment le fichier d’entrée du profil sélectionné. L’accès aux worktrees limité aux sessions du plugin est activé uniquement pour `26.1209.22210`, avec la garde Windows quand la fenêtre annonce `Win32` et la garde macOS quand elle annonce `MacIntel` ([ADR 0036](../adr/0036-controle-local-macos.md)). Le [test de sélection](../../packages/codex-adapter/test/profiles/profile-selection.test.ts) vérifie ce choix avec des plateformes simulées, ainsi que l’existence des chemins de profil signalés.

La campagne du 12 décembre a vérifié la barre de projets, le clic sur un message, le remplacement et la restauration de la zone agent, la navigation et la portée des tours. Le [relevé anonymisé](../../packages/codex-adapter/test/fixtures/26-1209/witness.json) conserve les six comportements du témoin avec la provenance `replayed` pour les tests hors ligne.

**Qualification globale bloquée.** Sur 48 contrôles, 44 ont réussi et aucun n’est cassé. Trois observations manquent dans cette exécution après redémarrage, la présence d’un chat classé sous un projet, la notification de création de conversation et une demande d’approbation. Le contrôle `menu.page` est dégradé car l’ancien chemin des menus natifs est indisponible. Sur les 100 paires mesurées, 98 correspondent. Le menu diverge en clair et sombre sur la largeur minimale, le fond, le flou, l’ombre et la taille de police du conteneur. Le kit conserve des menus opaques conformément au choix de design. Ces différences restent visibles dans le verdict strict.

Points de contrôle du dépôt — [lancement](../../apps/patcher/src/distributions/windows/copy/launch.ts), [verdict de doctor](../../apps/patcher/src/distributions/windows/copy/doctor.ts), [sondes](../../packages/codex-adapter/src/conformance/run.ts), [ordre d’injection](../../packages/loader/test/inject.test.ts), [cycle d’une ancre](../../packages/codex-adapter/test/adapter.test.tsx) et [captures du kit](../../tools/visual/src/scenarios/scenarios.ts).

## Périmètre du contrôle implémenté

Le [doctor](../../apps/patcher/src/distributions/windows/copy/doctor.ts) distingue deux décisions. En mode informatif, `ok` reste le résultat historique de conformité et `qualification.ok` indique si toutes les preuves du périmètre contrôlé sont réunies. Avec `strict: true`, `ok` reprend `qualification.ok`. Le CLI peut donc signaler un échec avec le même test dans les deux modes.

Le mode strict exige `attach: true`. Il ne démarre et n’arrête aucun processus. **Le pilote doit avoir vérifié l’isolation de la cible avant tout appel.** Un port de débogage ne prouve pas cette isolation. L’identité Store, les empreintes des binaires et des plugins, l’ordre de démarrage, le confinement et l’autorisation effective de charger les plugins restent à vérifier séparément.

Le [tableau des preuves exigées](../../apps/patcher/src/qualification/qualify.ts) couvre les huit ancres du SDK, le cœur, le transport, les conversations, la surface agent, les approbations, les onglets, la navigation, les menus, la fenêtre, les raccourcis et le kit. Seules les capacités énumérées sont évaluées. Une capacité absente du tableau, notamment la délégation d’Orchestrator, reste sans qualification.

- Un profil de repli, un pont absent, des diagnostics incohérents, un rapport hors de l’intervalle de mesure ou un contrôle inconnu bloquent toutes les capacités. Les dates permettent de rejouer une exécution historique dans son intervalle d’origine.
- Chaque contrôle requis doit apparaître une seule fois avec `status: "ok"` et `source: "observed"`. Le rapport distingue absence (`missing`), doublon ou incohérence (`invalid`), omission (`skipped`), dégradation (`degraded`) et panne (`broken`). Une panne locale identifiée bloque la capacité concernée et le verdict global.
- La [fidélité](../../apps/patcher/src/qualification/fidelity.ts) exige la même version et le même profil. La sonde de conformité énumère les références et leurs parties avant les mesures. Chaque paire doit être complète, unique et sans différence en clair et sombre. Le profil de référence prévoit 50 paires par thème. Une mesure omise ou en écart bloque la fidélité et le kit.
- Le clic sur Mods doit sélectionner l’entrée et ouvrir une seule zone dans le panneau attendu. La sonde attend cet état dans un délai borné. Les [scénarios témoins v1](../../packages/codex-adapter/src/conformance/behavior.ts) vérifient placement, unicité, bouton accessible, effets du clic, retour de la cible, déchargement et ordre des tours A/B/enfant. Le patcher vérifie aussi la trace normalisée. Les preuves `replayed` et `simulated` restent insuffisantes pour une observation dans Codex.

### Témoin d’un chat de test

Le mode strict utilise les vrais services de la fenêtre. La sonde informative n’installe aucun témoin. Exécuter uniquement dans une copie jetable dont on a vérifié le profil, le processus et le port local. Désactiver les plugins qui occupent les cibles à mesurer. La sonde respecte un remplacement de vue préexistant.

1. Activer `plugins["codex-adapter"].config.qualification` dans le `config.json` de la copie puis la recharger. Ce réglage seul ne lance aucun test. La sonde exige un profil exact et la fenêtre principale.
2. Préparer deux conversations racines locales, un projet listé et un seul enfant direct de la conversation A. Le pilote conserve les identifiants synthétiques. Pour fixer explicitement la cible du test, renseigner `qualificationChatId` et éventuellement `qualificationMessageId` dans la même configuration avant le chargement. Sans identifiant de message, la sonde choisit la première réponse visible du chat prévu avant de monter le composant.
3. Afficher A et vérifier son identité. Appeler `await globalThis.__chatgptMod.probe("routing.start")` dans la page de test. Vérifier le retour `true`. Ce contrôle lie les deux racines et l’enfant par lecture du serveur. Aucun tour n’est envoyé par la sonde.
4. Le pilote lance un tour de A, affiche B puis lance successivement un second tour de A, un tour de B et un tour de l’enfant. Attendre la fin de chaque tour. Revenir sur A. Lancer dans les deux minutes `bun run codex-mod doctor --strict --attach --port <port>` avec le même `CHATGPT_MOD_HOME`. La sonde consomme le relevé une seule fois et compare les identifiants aux historiques du serveur. Une cinquième notification est conservée pour détecter les doublons.
5. Les actions React temporaires et la restauration sont mesurées avant la navigation vers l’accueil et les réglages. Le rapport sépare les mesures absentes, les erreurs et les écarts de rendu. Vérifier aussi le code de sortie. Une mesure partielle ne qualifie pas le build.

La [trace sérialisée](../../packages/codex-adapter/src/conformance/behavior.ts) contient uniquement des alias, compteurs et états. Les identifiants de conversation et le contenu du chat restent dans la fenêtre. Les numéros des tours sont attribués à partir des deux derniers tours de A, du dernier de B et du dernier de l’enfant. Une réception hors ordre, une autre origine, un doublon ou une cible différente produisent une contradiction.

Chaque section est facultative et indépendante du témoin `header`. Pour qualifier les trois capacités, fournir `source: "observed"`, `testChat: "A"` et les mesures suivantes.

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

## Déclenchement et environnement

1. **Chaque changement du dépôt** exécute `bun run check`. Le contrôle Windows ajoute `test:visual`, le rejeu hors ligne des scénarios de comportement et une vérification de la liste des capacités. Un ajout d’ancre, d’événement, de commande ou de droit sans scénario associé échoue. Le kit de test du SDK et l’adaptateur réel doivent satisfaire les mêmes attentes observables.
2. **Chaque nouveau candidat** reçoit une identité comprenant version Store, version interne, empreinte du build, version du profil, révision du cœur, protocole, versions et empreintes des plugins. Une modification invalide les preuves concernées, même sans mise à jour Store. Au premier lancement, vérifier l’identité avant de charger des plugins utilisateur. Tester aussi le retour à l’ancienne version.
3. **La qualification** lance une copie de test avec profil Chromium, `CHATGPT_MOD_HOME`, configuration, plugins, `CODEX_HOME` et répertoire de travail jetables. N’autoriser que le plugin témoin et les comptes, projets et conversations synthétiques. Aucun accès aux chats existants, aucune écriture dans le profil réel ou l’installation officielle. Si le confinement n’est pas démontré, ne pas lancer la sonde.
4. **Sur la copie**, exécuter la conformité et la fidélité complètes puis les scénarios réels. Distinguer visiblement `simulé`, `rejoué` et `observé dans Codex`. Remplacer les effets externes par des doubles contrôlables. Si une fonction a besoin d’un véritable service, seule une exécution autorisée en environnement de test peut la qualifier de bout en bout.
5. **Pendant l’utilisation**, surveiller les invariants peu coûteux du cœur, notamment perte d’ancre, doublon, changement de portée, schéma inconnu, erreur de rendu et absence de réponse. Une régression tardive retire la capacité concernée, même pour un candidat précédemment validé.

### Précondition de sûreté pour `config.toml`

La garde de [l’ADR 0024](../adr/0024-config-codex-partagee.md) répare après écriture. Un lecteur peut mémoriser un chemin de copie pendant cet intervalle. Une seconde réparation différée ne suffit pas à prouver la sûreté.

- Pour les essais, imposer l’isolation avant de démarrer le moindre processus. Pour l’usage normal, séparer les chemins propres à la copie des données que l’utilisateur souhaite partager. Le choix technique reste à valider. Une version est refusée si elle publie même brièvement un chemin de copie dans le fichier commun.
- Sur deux profils **synthétiques**, intercaler un lecteur à chaque écriture du démarrage, pendant une mise à jour, une modification concurrente et un arrêt brutal. Vérifier chaque valeur observée, le chemin du prochain auxiliaire lancé et la conservation des modifications tierces. Le seul contenu final du fichier ne constitue pas une preuve.
- Simuler également un processus actif, une référence de configuration et un retour à la version précédente. `prune` les protège. Ne jamais nettoyer automatiquement une copie de l’utilisateur au cours d’une qualification.

## Trois références pour la même scène

Comparer la scène native du dernier build approuvé, la scène native du candidat et la scène du candidat avec plugin témoin. Les deux premières révèlent ce qui a changé dans Codex. Les deux dernières isolent ce que modifie l’injection. Après déchargement, la scène doit retrouver le comportement et la présentation du candidat natif.

- **Rendu** — captures de la fenêtre et des zones critiques. Figer dimensions, échelle, polices, thème, langue et animations. Masquer uniquement les valeurs volatiles identifiées. Conserver les seuils existants du kit pour sa galerie. Pour chaque région injectée, comparer séparément sa géométrie, son affichage et son contraste. Un petit bouton disparu doit échouer même si l’écart global est inférieur à 0,1 %.
- **Structure** — instantané sémantique réduit aux ancres, rôles accessibles, états, relations de placement, ordre du focus et nombre d’instances par cible. Les classes générées et identifiants privés restent dans l’adaptateur. Inclure les zones natives qui doivent rester inchangées.
- **Comportement** — trace normalisée des actions et effets observables. Préserver ordre causal, cardinalités, correspondance chat/tour/enfant, réponses et absence d’effets interdits. Remplacer les identifiants réels par des alias stables. Utiliser une horloge contrôlée hors ligne. Une attente bornée repose sur un état observable, y compris si la fenêtre était masquée.

Exemple de référence proposée pour le parcours Orchestrator. Le pilote de test compte les départs indépendamment des événements déclarés par le plugin.

```json
[
  { "action": "enable", "chat": "A", "agentViews": 1, "nativeAgentVisible": false },
  { "action": "submit", "chat": "A", "nativeTurns": 0, "childStarts": 1 },
  { "action": "switch", "chat": "B", "agentViews": 0, "nativeAgentVisible": true },
  { "action": "submit", "chat": "B", "nativeTurns": 1, "childStarts": 0 },
  { "action": "resume", "chat": "A", "agentViews": 1, "childStarts": 0 },
  { "action": "stop-and-disable", "chat": "A", "agentViews": 0, "nativeAgentVisible": true }
]
```

## Matrice minimale de qualification

Chaque ligne associe une scène nominale et une défaillance volontaire. Exécuter les défaillances sur doubles ou fixtures contrôlées. Le test doit échouer pour le motif attendu avant de considérer le contrôle comme opérationnel.

| Surface                     | Preuve attendue                                                                                                                   | Panne témoin à détecter                                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Installation et démarrage   | Version et profil reconnus, pont prêt, hôte puis configuration puis plugins autorisés, une fois                                   | Profil de repli, manifeste incompatible, pont absent, injection doublée ou plugin désactivé exécuté     |
| Ancres React                | Montage, interaction, nouveau rendu, disparition et retour de la cible, déchargement et restauration                              | Ancre trouvée au mauvais endroit, hôte dupliqué, bouton visible sans action, écouteur survivant         |
| Barre latérale et messages  | Projets, chats et actions attachés à la bonne ligne malgré tri, filtre, défilement et changement de chat                          | Ligne recyclée qui garde l’action du message précédent                                                  |
| Compositeur et agent        | Texte, pièces jointes, réglages, annulation et envoi par clavier ou clic, y compris sur un nouveau chat                           | Double soumission, perte de brouillon, mauvais modèle ou mauvais destinataire                           |
| Événements et approbations  | Séparation A/B et enfants, ordre, réponse unique, veto, délai expiré et maintien du choix humain                                  | Ancien événement attribué au chat visible, demande inconnue approuvée ou réponse en double              |
| Transport et protocole      | Schémas, corrélation des requêtes, erreurs, délais et reconnexion                                                                 | Champ requis absent, message inconnu traité comme succès ou réponse tardive appliquée à une autre tâche |
| Menus, réglages et fenêtres | Menu de lien natif, navigation clavier, menus opaques, réglages sans retrait, thème secondaire, raccourcis, restauration et focus | Entrée inaccessible, raccourci doublé, onglets déplacés, faux échec de Mods en fenêtre masquée          |
| Rendu et accessibilité      | Clair/sombre, français/anglais, petite et grande fenêtre, échelle 100 % et 150 %, parcours clavier                                | Contrôle coupé, focus piégé, nom accessible absent, couleur ou géométrie hors tolérance                 |
| Droits et données           | Isolation par plugin et projet, migration, révocation, quota, interruption et reprise                                             | Accès inter-projet, opération après révocation ou écrasement d’une modification concurrente             |
| Orchestration               | [Parcours d’acceptation](orchestrator/index.md), deux fenêtres, preuves liées au bon commit                                       | Parent exécutant, enfant orphelin, fusion après changement de révision ou production non autorisée      |
| Stabilité                   | 50 cycles montage/démontage et navigation. Relever nombre de racines, abonnements, tâches et latence au 95e percentile            | Ressource résiduelle ou dépassement du budget défini pour la machine de référence                       |

## Verdict, diagnostic et reprise

- Produire un rapport par exécution dans `reports/<version>/<runId>/`. Associer à chaque capacité la scène, le type de preuve, le résultat, la référence approuvée, l’écart, le fichier de profil concerné et les plugins touchés. Conserver localement les captures avant/après, les différences et la trace expurgée. Un rapport absent, périmé ou incomplet ne vaut jamais réussite.
- **Bloquer le candidat** pour un échec d’isolation, de démarrage, du pont commun ou de l’intégrité du rapport. En cas de build inconnu, interdire les plugins utilisateur jusqu’à qualification. Préserver la dernière copie qualifiée utilisable. Si aucune copie sûre n’est disponible, signaler le problème et laisser l’application officielle intacte.
- **Désactiver la capacité** si son test requis est `broken`, `skipped`, expiré ou non concluant. Un `degraded` exige une décision explicite pour le scénario concerné. Le plugin peut continuer sans un droit optionnel. Un écart visuel non classé attend une revue. Une perte de fonction ou d’accessibilité bloque toujours la surface.
- **Réussite** uniquement si toutes les preuves obligatoires du périmètre annoncé sont présentes et valides. Une exécution partielle, un contournement développeur ou une nouvelle tentative réussie après panne intermittente ne donne jamais seul un feu vert global. Le processus de qualification rend un code non nul si le périmètre demandé échoue.
- Pour accepter une évolution volontaire, examiner les différences, corriger le profil et les fixtures nécessaires, versionner la nouvelle référence avec la justification, puis rejouer les cas positifs et négatifs. Aucun `visual:update` automatique. Une référence du candidat ne peut servir à le valider contre lui-même.

**Première livraison attendue** — un rapport Windows rejouable sur le dernier build qualifié et le candidat, démontrant détection d’une ancre déplacée, d’un clic sans effet, d’un événement transmis au mauvais chat et d’un contrôle obligatoire ignoré. Ces quatre pannes doivent laisser la suite PNG du kit inchangée et faire échouer la qualification comportementale.
