# Attribuer une analyse en lecture seule

Pour analyser une même révision en parallèle, affectez une copie distincte à chaque enfant direct. Le SDK demande au serveur de restreindre le tour de cet enfant. Le texte de la mission peut rester identique quel que soit le mode.

```ts
import { type AgentScope, openAgentJobs } from "@chatgpt-mod/sdk"
import { Effect } from "effect"

export const analyze = (scope: AgentScope, id: string, agentId: string, text: string) =>
  Effect.gen(function* () {
    const jobs = yield* openAgentJobs(scope)
    return yield* jobs.dispatch(id, agentId, text, { worktree: true, readOnly: true })
  })
```

Les autres options de tour, dont le modèle et l’effort, restent disponibles. Avec `{ worktree: true }` ou `{ worktree: true, readOnly: false }`, le tour autorise l’écriture dans la copie vérifiée. Un envoi ordinaire sans option conserve son comportement.

## Avant l’envoi

1. Suivre le [parcours de délégation](parent-hooks.md) dans la même portée Effect. Réserver le parent avec `sessions.requireDelegation(chatId)` et confirmer le niveau attendu par `sessions.protection(chatId)`. Une application qui exige `protected` doit toujours refuser `guarded`.
2. Ouvrir `openAgentJobs(scope)` et `openAgentWorktrees(scope)` pour le même projet et le même parent. Affecter la copie avec `trees.acquire(agentId, key)`. Si les missions doivent lire le même SHA, comparer `(yield* trees.preflight(agentId, key)).head` à la révision retenue pour le groupe. Chaque mission garde sa propre clé de copie et son propre identifiant d’envoi.
3. Appeler `jobs.dispatch`. Chaque départ revérifie la réservation et la protection du parent. Les contrôles de protection des enfants d’un même parent passent à tour de rôle. Leurs tours peuvent ensuite s’exécuter en parallèle. Le recadrage par `jobs.steer` reste sur le tour confirmé.

## Garantie et limites

La capacité facultative `Sessions.startReadOnlyWorktreeTurn(target, text, options?)` reprend la signature de `startWorktreeTurn`. Elle exige un contrôle `Preflight` de la copie et une politique de lecture seule imposée par le serveur. Un hôte qui expose seulement la voie en écriture ne peut pas recevoir une mission en lecture seule.

Sur le profil exact `26.1209.22210` sous Windows et macOS, le [contrôle local](../adr/0028-controle-local.md) reste `guarded`. L’adaptateur confirme la copie propre, le dossier, la filiation directe, la disponibilité et les hooks du parent et de l’enfant. Il fixe le dossier et la racine de travail sur la copie et transmet à `turn/start` la politique `readOnly`, réseau désactivé et approbations `never`. Même un texte identique à la consigne de création reste un message utilisateur de l’enfant. Les profils non reconnus n’exposent pas cette capacité.

La restriction porte sur les écritures locales du tour couvert par la sandbox. Elle ne limite pas toutes les lectures au dossier, ne verrouille pas le SHA et ne contrôle ni les autres clients ni les outils hébergés. Une autre opération peut changer les fichiers. Vérifier de nouveau la révision avant de rapprocher les résultats.

## Refus et reprise

- `InvalidInput` si `readOnly: true` est demandé sans `worktree: true`. Une capacité absente ou une affectation non confirmée empêche le départ avant réservation de l’envoi (`Unavailable`).
- `WrongScope` si la cible diverge ou si la même clé sert à changer de mode. Le reçu `AgentJob` conserve `readOnly: true` pour une analyse. Les reçus existants sans ce champ restent lisibles et ne justifient aucune lecture seule. Aucune migration nécessaire.
- Après réservation, un contrôle refusé, une erreur du serveur ou une réponse perdue laisse l’envoi `Unconfirmed`. Conserver la clé et rapprocher le reçu de l’historique selon le [contrat des sessions](session-control.md). Aucun nouvel essai automatique ni repli en écriture.

## Vérification

Le [simulateur](../../packages/sdk/test/codex-simulator.test.ts) accepte `allowWorktrees: true` avec `allowGuardedSession: true` ou `allowProtectedSession: true`. Les appels de `server.turns` et `server.steering` exposent `readOnly`. Pendant le tour, `trees.dirty` et `trees.commit` refusent une modification, même si la réponse de départ a été perdue. Le profil `protected` reste un double de test.

Le [contrat de transport](../../packages/codex-adapter/test/sessions/tool-guard.test.ts) vérifie la requête et les refus. Sous Windows et macOS, `bun run test:session-live -t "scoped PreToolUse"` exerce le [CLI autonome](../../packages/codex-adapter/test/sessions/live/guard.ts) avec un profil jetable, un modèle simulé et une affectation de copie fournie par le test. L’enfant lit un témoin, échoue à créer et modifier des fichiers, puis réussit ces écritures lors des tours développeur.
