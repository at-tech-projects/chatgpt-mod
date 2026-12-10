# 0011 — Interception du trafic de la page : observer partout, modifier peu

- Statut : accepté
- Date : 2026-12-11

## Contexte

Les plugins veulent suivre la conversation, lire et transformer un prompt, et, au niveau avancé, voir ou réécrire des requêtes app-server. Sur 26.1201 le trafic passe par trois chemins ([catalogue](../research/hooks/README.md)) : messages `window` entrants, messages de page sortants (`sendMessageFromView`), et une RPC Cap'n Web sur `MessagePort` qui porte l'essentiel (`sendMessage`, `startConversation`, `sendRequest`).

## Décision

**Observation (toujours, sans privilège)** : un écouteur `message` sur `window` (`source === window`, `hostId` du profil) décode les enveloppes avec Schema ; l'écouteur `codex-message-from-view` voit les envois de la page ; un enveloppement de `MessagePort.prototype.postMessage` (installé par l'adaptateur, retiré à son arrêt) voit les appels RPC. Les arguments RPC sont décodés en JSON simple (tableaux déséchappés, `["undefined"]` → `undefined`) ; toute autre forme spéciale (références `["export", n]`, dates…) reste opaque et est réémise telle quelle.

**Modification (seulement les requêtes sortantes)** :

- RPC : `intercept(méthode, fn)`. Quand un appel intercepté part, les messages suivants **du même port** sont retenus jusqu'à ce que l'appel réécrit soit posté, puis rejoués dans l'ordre : la session Cap'n Web voit toujours ses messages dans l'ordre d'origine.
- Messages de page : via le preload ([0010](0010-pont-renderer-main.md)) ; un seul gestionnaire par fenêtre, attaché tant qu'au moins un intercepteur existe.
- Les intercepteurs s'enchaînent dans l'ordre d'enregistrement, chacun recevant la sortie du précédent ; un intercepteur qui échoue est ignoré et journalisé ; un délai de 3 s (preload) protège l'envoi.
- Le trafic entrant n'est jamais modifié : l'app reste la seule source de vérité sur ce qu'elle reçoit.

**API publiques** : `transformPrompt` réécrit le texte des appels qui portent un prompt (profil `rpc.prompts` : `sendMessage` → `message.text` et `message.context.prompt` ; `startConversation` → `input`). Les annotations riches (`text_elements`, mentions) sont abandonnées quand le texte change, car leurs positions ne valent plus. `AppServer.interceptRequests(méthode, fn)` réécrit les `params` à la fois sur la RPC (`sendRequest`) et sur les messages de page.

## Conséquences

- La transformation de prompt marche sans le preload (monde principal seul) ; l'interception de messages de page en a besoin.
- `PromptSubmitted` donne le texte tel que tapé ; le serveur reçoit, affiche et conserve le texte transformé (vérifié : `::date` remplacé dans le message utilisateur enregistré).
- La connaissance des chemins, des noms de méthodes RPC et des champs de prompt vit dans le profil 26.1201 de l'adaptateur. Une autre version peut changer la RPC : l'API publique ne bouge pas, le profil oui.

## Alternatives écartées

- Intercepter la touche Entrée du composer et réécrire l'éditeur : synchrone seulement, fragile (ProseMirror), et ne couvre pas les autres chemins d'envoi.
- Réécrire `turn/start` : la page ne l'envoie pas sur 26.1201.
- Modifier les notifications entrantes : risque d'état incohérent dans l'app pour un bénéfice faible.
