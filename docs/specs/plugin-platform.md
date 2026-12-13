# Plateforme d’exécution du SDK

Cette fiche suit une extension depuis sa déclaration jusqu’à son arrêt dans une fenêtre de Codex. La [référence publique](plugin-api.md) décrit les services et leurs signatures.

## Du paquet au chargement

1. La [découverte des workspaces](../../tools/devtools/src/plugins/discovery.ts) lit la version du paquet et les champs `chatgptMod.id`, `name` et `entry`. La recherche porte sur les sous-dossiers directs de `plugins/`, `plugins/examples/` et `apps/`. Un identifiant invalide ou dupliqué fait échouer le build. Voir [le manifeste source](plugin-api.md#un-plugin).
2. Le [build](../../tools/devtools/src/build/build.ts) produit `dist/plugins/<id>/renderer.js` et `plugin.json`. Le manifeste généré contient `id`, `name`, `version` et `protocol`. Le [protocole](../../packages/protocol/src/contract.ts) vaut actuellement `1`. L’hôte fournit les modules partagés au bundle. Pour installer un bundle déjà construit, consulter le [registre local signé](registry.md).
3. Au chargement d’une page prise en charge, le [chargeur](../../packages/loader/src/main/plugins.ts) écarte les bundles exclus, illisibles, incompatibles ou désactivés. Plusieurs bundles admissibles portant le même identifiant sont tous écartés. Le [processus principal](../../packages/loader/src/main/inject.ts) installe l’hôte dans la page, lui transmet la configuration, puis exécute les bundles retenus.
4. L’[hôte](../../packages/runtime/src/host.ts) attend la publication des services déclarés dans `inject`. Il décode la configuration puis lance `setup(config)` dans une portée Effect. Une configuration invalide ou un échec de démarrage donne l’état `failed`. Si un service requis disparaît, l’hôte arrête les dépendants concernés et libère les ressources acquises dans leurs portées.

## Ce qu’un service permet de conclure

| Question                                                | Vérification                                                                                                                                                                                                            |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Puis-je monter une vue ici ?                            | Examiner le résultat de `mount`. Une ancre reconnue peut avoir zéro instance sur l’écran courant. Pour remplacer une zone native, vérifier aussi [l’identité et la disponibilité de la surface](session-surfaces.md).   |
| Puis-je utiliser cette opération sur Windows ou macOS ? | Partir du [profil de la version applicative](hooks.md), puis examiner le résultat de l’opération dans la fenêtre concernée. Un service peut comporter des méthodes facultatives.                                        |
| Qu’est-ce qui survit à la fermeture d’une vue ?         | Un abonnement acquis par un hook se termine au démontage. Une ressource de `setup` peut vivre jusqu’à l’arrêt de l’extension. Conserver explicitement les [données versionnées](storage.md) nécessaires à la reprise.   |
| Un travail a-t-il démarré ou pris fin ?                 | Utiliser la [filiation, les identifiants de tour et les reçus persistés](session-control.md). Après une réponse perdue, rapprocher le reçu avec l’historique avant de réessayer.                                        |
| Une opération sur le dépôt est-elle autorisée ?         | Vérifier séparément le [consentement au projet](../adr/0030-acces-depot.md), le niveau de protection de la session et l’affectation de la copie. Déclarer un service dans `inject` exprime une dépendance de démarrage. |

Le code du bundle s’exécute dans la page et partage son environnement JavaScript. Ce modèle suppose du code de confiance. La signature du registre vérifie la provenance et l’intégrité du contenu, sans isoler son exécution.

## Vérification hors ligne

Les [tests de découverte](../../tools/devtools/test/plugins.test.ts) couvrent les doublons et les identifiants invalides. Les [tests d’injection](../../packages/loader/test/inject.test.ts) exercent le chargeur sur des bundles locaux. Pour simuler une surface indisponible, utiliser les [doubles du SDK](testing-plugins.md).
