# 0018 — Réponses des plugins aux demandes d'approbation

- Statut : accepté (vérifié en direct sur Codex 26.1201.41126 le 2026-12-11)
- Date : 2026-12-11
- Complète : [0011](0011-interception-du-trafic.md), [0012](0012-evenements-et-niveaux-d-api.md)

## Contexte

Quand l'agent veut exécuter une commande, modifier des fichiers ou obtenir des permissions, l'app-server envoie une requête au client (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`) et Codex affiche une carte « Refuser / Autoriser ». Jusqu'ici le cœur ne faisait que publier `Conversation.ApprovalRequested` à partir d'une fixture. Un plugin doit pouvoir répondre (« approuver les commandes en lecture seule », « refuser `rm -rf` ») sans connaître le protocole, et l'utilisateur doit toujours savoir qui a décidé.

Observé en direct sur 26.1201 :

- le main process de l'app gère lui-même les requêtes du serveur (son « host manager ») et pousse l'état de chaque chat à la page par la RPC du `MessagePort` : un appel entrant dont le premier argument porte `requests: [{ method, id, params }]`. Aucune requête n'arrive en message `window` dans ce mode ; le chemin `mcp-request` diffusé aux fenêtres n'existe que sans host manager ;
- la page répond par `sendMessageFromView({ type: "mcp-response", hostId, threadId, response: { id, result } })` ; le main transmet la réponse au serveur, qui notifie `serverRequest/resolved` ; l'app retire alors la requête de son état : la carte disparaît et l'élément affiche le résultat (commande exécutée, ou tour interrompu) ;
- une requête peut restreindre ses décisions (`availableDecisions`) : une demande d'exécution hors bac à sable n'offre que `accept` et `cancel` ;
- sur `window`, un écouteur en capture ne passe pas avant un écouteur déjà enregistré (l'ordre d'enregistrement prime ; sur un nœud, la capture passe d'abord) : le cœur, chargé après l'app, ne peut pas retenir un message avant elle.

## Décision

**API (SDK)** : `onApproval(handler)` enregistre un gestionnaire jusqu'à l'arrêt du plugin ; il reçoit une `ApprovalRequest` typée (union par `kind` : `command` avec `command` tel que Codex l'affiche, `commandLine`, `cwd` ; `file-change` avec `files` et `grantRoot` ; `permissions` avec `network`, `read`, `write`), toujours avec `chatId`, `turnId`, `reason`, `summary`, `origin` et `active` ([0019](0019-chat-courant-et-filtrage-des-evenements.md)). Il renvoie, en valeur, Promise ou Effect, `Approval.allow()`, `allowForSession()`, `deny()`, `cancel()` ou `ask()`, avec une note facultative. `Conversation.ApprovalRequested` reste l'observation (elle couvre aussi les questions `user-input`, auxquelles un plugin ne répond pas) ; `Approvals.log` / `useApprovalLog()` donnent le journal.

**Ordre et priorité** : tous les gestionnaires sont interrogés en même temps ; la réponse la plus restrictive l'emporte : annuler > refuser > approuver une fois > approuver pour la session > `ask`. Le résultat ne dépend donc ni de l'ordre de chargement ni d'une priorité déclarée : un plugin ne peut pas en court-circuiter un autre pour approuver ce que celui-ci refuse.

**`ask`** : le cœur ne fait rien ; la carte de Codex se comporte comme sans plugin.

**Délai** : 3 s par demande. Un gestionnaire qui échoue ou ne répond pas à temps compte comme `ask` (journalisé) ; une réponse tardive est ignorée et la carte reste à l'utilisateur.

**Cohérence de l'UI** : la carte de Codex s'affiche dès l'arrivée de la demande (on ne peut ni retenir le message `window`, ni retarder l'appel RPC du main sans remplacer l'écouteur du port de l'app). Quand un plugin décide, le cœur répond au serveur ; la requête est résolue, l'app retire la carte et montre le résultat dans le chat. Si l'utilisateur a déjà répondu (`serverRequest/resolved` reçu), le cœur n'envoie rien. Chaque demande est traitée une fois par fenêtre, quel que soit le chemin par lequel elle arrive (état poussé à chaque mise à jour du chat, ou message `window`).

**Correspondance avec le protocole** (adaptateur) : commande et fichiers `accept` / `acceptForSession` / `decline` / `cancel` ; si la requête n'offre pas `decline`, un refus est envoyé en `cancel` (le tour s'arrête), et une approbation de session devient une approbation unique. Permissions : approuver accorde le profil demandé (portée `turn` ou `session`), refuser accorde un profil vide ; le protocole n'a pas d'annulation, `cancel` vaut refus.

**Sécurité** :

- chaque décision d'un plugin est journalisée dans la console (`[chatgpt-mod] command "echo chatgpt-mod": deny by example-approval-guard`) et dans `Approvals.log` (votes de chaque plugin, 100 dernières entrées), et le cœur affiche une notification « Commande refusée par <plugin> » avec la commande et la note ;
- un réglage global du cœur, « Laisser les plugins approuver » (section du cœur dans la page « Mods », `config.json` → `plugins["codex-adapter"].settings.autoApprove`, vrai par défaut), désactive l'auto-approbation : les approbations des plugins deviennent `ask` (note « auto-approval disabled »), leurs refus s'appliquent toujours ;
- les plugins ne voient ni méthode, ni enveloppe, ni id de requête du protocole : le profil du build porte la lecture de l'état RPC (`rpc.serverRequests`) et l'enveloppe de réponse (`traffic.response`).

## Conséquences

- Testable sans Codex : `testCore().requestApproval(request)` rend l'enregistrement du journal, `approvals.setAutoApprove(false)` coupe le réglage, `approvalTimeout` raccourcit le délai. Exemple : `plugins/examples/approval-guard` (listes d'approbation et de refus réglables).
- Le doctor vérifie `approvals.answer` (envoi page → main) et `approvals.requests` (requêtes décodées dans la session).
- Plusieurs fenêtres reçoivent l'état d'un même chat : chacune peut répondre ; le serveur ne retient que la première réponse.
- La carte apparaît brièvement avant une réponse de plugin ; c'est le prix de ne pas remplacer le port RPC de l'app.

## Alternatives écartées

- Retenir le message `window` avec un écouteur en capture et `stopImmediatePropagation` : implémenté puis retiré, l'écouteur de l'app passe avant (vérifié en direct) et ce chemin n'est pas utilisé sur 26.1201.
- Retarder l'état poussé par le main en remplaçant l'écouteur du port RPC : il faudrait s'installer avant que l'app crée son port, et l'état contient tout le chat, pas seulement la requête.
- Une priorité numérique ou « la première réponse gagne » : l'ordre de chargement déciderait de la sécurité.
- Retenir la carte côté main (loader) : demanderait de patcher le host manager de l'app.
