# Préparer le projet

## Choisir où conserver les tickets

Ouvrez **Paramètres**, puis **Mods** et **Orchestrator** dans la liste. Choisissez le **Projet**, puis la **Source** dans la section **Tickets**, et cliquez sur **Enregistrer**. Pour **GitHub Issues**, saisissez le dépôt dans **Dépôt** au format `propriétaire/dépôt`. Tant que vous n’avez pas enregistré, la page affiche **Modifications non enregistrées**. **Annuler** rétablit les valeurs enregistrées. Si le projet manque, ouvrez d’abord **Orchestrator** dans une conversation de ce projet.

| Source            | Quand la choisir                                       | Où vont les modifications                                          |
| ----------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| **SQLite local**  | Pour démarrer immédiatement. C’est le réglage initial. | Dans une base locale propre au projet.                             |
| **Markdown**      | Pour lire les tickets sous forme de fichiers.          | Dans un dossier local géré par le mod, avec un fichier par ticket. |
| **GitHub Issues** | Pour travailler sur les issues d’un dépôt partagé.     | Dans le dépôt `propriétaire/dépôt` avec votre compte GitHub CLI.   |

Les sources locales se trouvent à côté du fichier de configuration du mod, dans le dossier portant le suffixe `.trackers`. Changer de source affiche une autre liste et conserve les tickets précédents à leur emplacement. Revenez au réglage précédent pour les retrouver. Le journal des agents et les validations restent sur cet ordinateur, dans le suivi de la conversation qui les a lancés.

**GitHub Issues** nécessite une session GitHub CLI déjà connectée. Vérifiez le dépôt et le compte avant de créer ou modifier une issue. Ces actions sont visibles par les personnes ayant accès au dépôt. Si l’enregistrement reste incertain, consultez l’issue sur GitHub puis cliquez sur **Actualiser** avant toute nouvelle tentative. Corriger les majuscules ou minuscules du nom du dépôt conserve le suivi des tickets et le brouillon ouvert.

## Choisir le cadrage des nouveaux tickets

Sur la page **Orchestrator** des paramètres, sélectionnez le **Projet**. Dans la section **Agents**, faites votre choix sous **Spécialistes du cadrage**, puis cliquez sur **Enregistrer**.

- **Simple** est le réglage par défaut, y compris pour les projets existants. Un seul agent prépare la spécification.
- **2** spécialistes étudient le périmètre et les critères de validation.
- **3** ajoute l’analyse des parcours utilisateur et de l’accessibilité.
- **4** ajoute l’analyse des risques et des scénarios de reprise.

Les spécialistes travaillent en parallèle. Chacun occupe une place parmi les **Tâches simultanées**. Avec quatre spécialistes et deux places, deux analyses au maximum avancent à la fois. Un autre agent attend toutes les contributions, puis rédige une synthèse. Vous validez une seule spécification.

Le projet conserve ce choix si vous changez de source ou de limite de tâches. Il s’applique au premier lancement de chaque ticket. Les tickets déjà lancés gardent leur cadrage, même après une pause. Pour revenir à un seul agent sur les prochains tickets, choisissez **Simple** et enregistrez.

## Activer le travail des agents

Le contrôle de la session et l’accès au dépôt sont indépendants.

1. **Une session dédiée.** Sur la version compatible de Codex pour Windows ou macOS, activez **Orchestrator** sur l’écran Nouveau chat du projet : votre premier message crée la session et son premier ticket. Vous pouvez aussi ouvrir **Orchestrator** depuis un chat d’origine, au repos à la racine du dépôt. Choisissez **Session distincte avec contrôle local** puis **Créer la session encadrée**. Le nouveau chat démarre en lecture seule. Le contrôle strict reste indisponible sur les versions officielles testées.
2. **Un dépôt Git autorisé.** Vérifiez que le dépôt contient un premier commit. Dans la session encadrée, cliquez sur **Lancer** pour un ticket ou un lot. Si le projet n’a pas encore accès au dépôt, une fenêtre vous demande de confirmer le chemin. Vérifiez-le avant d’accepter. Le lancement continue sans autre clic si la session et les tickets sont toujours valides.

Le mod mémorise l’accès pour ce projet. Le gestionnaire peut créer et retirer des copies de travail Git, appelées _worktrees_, et enregistrer un commit local sur une branche de ticket à la demande de l’agent. Les permissions de Codex restent en vigueur. Retirer l’accès conserve les branches et les copies existantes.

Si le chemin vous surprend, annulez. Aucun agent ne démarre pour cette sélection. Vérifiez la racine du dépôt et le projet de la conversation avant de réessayer. Si une autre confirmation est en cours, terminez-la d’abord. Si l’accès reste indisponible, vérifiez que la version du mod permet cette confirmation et que la session est toujours encadrée.

[Voir la création du premier worktree](parcours.md#2-quand-apparait-le-premier-worktree) et [le passage du code à l’agent suivant](parcours.md#4-ou-va-le-code-quand-un-agent-termine).

## Ce que couvre le contrôle local

Le parent peut créer un sous-agent avec une consigne fixe. Le travail du ticket part ensuite vers cet enfant dans sa copie autorisée. Un hook s’exécute avant les outils locaux concernés, en PowerShell sous Windows et avec l’outil `osascript` intégré à macOS. Sur Mac, la copie moddée reste expérimentale et se lance avec son propre profil de développement. Les autres chats, y compris ceux du même projet, gardent leurs permissions. Le parent peut encore rédiger du texte. Certains outils hébergés et les actions d’autres clients peuvent échapper au contrôle. Si vous avez besoin d’une garantie absolue, restez en suivi seul.

Fermer le panneau ne désactive pas la règle. Pour retrouver un chat ordinaire, revenez au chat d’origine.

## Dimensionner une nouvelle session

Dans **Session distincte avec contrôle local**, laissez **Codex** pour garder son réglage ou choisissez **12**, **24** ou **48** avant de créer le chat. Ce réglage concerne uniquement cette session. **Reprendre la dernière session** réutilise le choix mémorisé. Le réglage des tâches simultanées du projet continue de limiter le travail en parallèle.

Comptez un agent par étape et un par spécialité. Deux tickets avec quatre spécialistes chacun demandent seize créations pour aller jusqu’à la revue, avant les corrections. Une capacité de 24 laisse de la place pour les reprises. Le plafond seul ne lance aucun agent. Chaque tour réellement effectué peut consommer votre quota.

Sur certaines versions, Codex peut continuer de compter un agent après son archivage. En cas de refus, laissez finir les agents en cours, relancez la copie moddée et reprenez le suivi depuis le chat d’origine. Vérifiez le contrôle local avant de cliquer sur **Reprendre** pour le ticket. Un envoi dont le résultat est incertain reste bloqué pour éviter un doublon.

## Création des agents et reprise

Le chat initial garde son historique. La session **Coordination des agents** peut afficher les activités natives de création. Le ticket et les instructions de travail sont envoyés à chaque agent séparément. Si votre modèle ne permet pas de confier ensuite du travail à un enfant, le suivi indique quel modèle compatible est utilisé pour le créer. Le modèle sélectionné est rétabli après la demande.

Au démarrage, le mod essaie de rétablir les contrôles du dernier parent enregistré. Si le suivi affiche **Contrôle local actif**, vous pouvez continuer. Sinon, suivez ces étapes.

1. Ouvrez d’abord le **chat d’origine**. Évitez d’ouvrir directement la session encadrée dans la barre latérale.
2. Ouvrez **Orchestrator** puis **Session distincte avec contrôle local** et cliquez sur **Reprendre la dernière session**. Le raccourci conserve uniquement la dernière destination créée depuis ce chat pour ce projet.
3. Vérifiez **Contrôle local actif** avant de continuer. Si Codex a déjà chargé cette conversation sans la règle, elle garde ses permissions ordinaires et Orchestrator bloque les lancements. Revenez au chat d’origine, relancez Codex et reprenez la session depuis ce chat.

[Retour au premier ticket](index.md) · [Suivre une exécution](suivi.md)
