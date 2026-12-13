# 0003 — Modèle de plugins façon Cordis, implémenté avec Effect

- Statut : accepté
- Date : 2026-12-10

## Contexte

Le modèle visé est celui de DeepSeek Harness, bâti sur Cordis : tout est plugin ; un plugin déclare les services dont il dépend (`inject`), publie des services sur un contexte partagé, et tout ce qu'il enregistre est libéré quand il est déchargé, ce qui rend le rechargement à chaud sûr. La stack impose Effect (services, layers, scopes, Schema).

## Évaluation de Cordis

Cordis apporte : `ctx.plugin(plugin, config)`, `inject` requis et optionnels, `ctx.provide`/services sur le contexte, effets libérés automatiquement (`ctx.effect`, `ctx.on`), plugins réutilisables et forks, configuration via Schemastery, rechargement à chaud via son loader. C'est mûr et éprouvé (écosystème Koishi).

Ce qui pèse contre l'intégration directe :

- deux systèmes d'injection de dépendances et de cycle de vie en parallèle (Cordis et Effect), alors que tout le reste du code est en Effect ;
- services exposés comme propriétés dynamiques de `ctx`, typés par augmentation globale de module (`declare module "cordis"`) : un plugin peut voir les services d'un autre sans les déclarer, et le typage dépend de l'ordre des imports ;
- configuration en Schemastery au lieu d'Effect Schema (deux langages de schéma) ;
- le loader et le rechargement à chaud de Cordis supposent Node et le système de fichiers, ce qui ne colle ni au renderer ni à notre chargement par bundles ;
- dépendance supplémentaire à embarquer dans l'hôte renderer.

## Décision

Réimplémenter les concepts de Cordis dans `packages/runtime` (environ 300 lignes testées) avec les primitives Effect :

| Cordis                           | chatgpt-mod                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `ctx.plugin(plugin, config)`     | `host.load(plugin, config)` ; recharger le même id remplace l'instance                                   |
| `inject: ["foo"]`                | `inject: [Foo]` avec des clés `Context.Service` typées ; `setup` ne peut utiliser que ce qui est déclaré |
| `ctx.provide` / `ctx.foo = impl` | `provide(Foo, impl)`, retiré à la fermeture du scope du plugin                                           |
| `ctx.effect`, disposables        | `Scope` par instance : tout `acquireRelease` / `addFinalizer` est libéré au déchargement                 |
| plugin en attente de services    | état `pending` avec la liste `missing`, démarrage automatique quand les services arrivent                |
| perte d'un service               | les dépendants actifs sont arrêtés **avant** leur fournisseur, puis repassent `pending`                  |
| Schemastery                      | `config: Schema` décodé depuis `config.json` ; erreur → état `failed` lisible                            |

L'hôte traite les commandes une par une dans une seule fibre (file `Queue`), donc les cycles de vie ne s'entrelacent jamais. Un `setup` doit rendre la main une fois installé (délai maximal 10 s) ; le travail de fond passe par `Effect.forkScoped`. Un service n'a qu'un fournisseur : un second `provide` de la même clé fait échouer le plugin concerné (`ServiceConflictError`).

## Conséquences

- Les plugins sont typés de bout en bout : oublier un service dans `inject` est une erreur de compilation dans `setup`.
- Le noyau ne dépend que d'`effect` et se teste sans DOM.
- Au moment de cette décision, restaient ouverts : plugins réutilisables et forks, `inject` optionnel, bus d'événements générique (`ctx.on`), chargement d'un plugin depuis un autre plugin (il bloquerait la fibre de commandes). Le [bus d’événements du SDK](0012-evenements-et-niveaux-d-api.md) a ensuite couvert le besoin d’abonnement.

## Alternatives écartées

- Embarquer Cordis tel quel, pour les raisons ci-dessus.
- Un registre maison sans Effect : il faudrait refaire à la main ce que `Scope` et `Context` donnent déjà.
