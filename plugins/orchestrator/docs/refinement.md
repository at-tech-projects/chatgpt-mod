# Affiner un besoin avant de créer des tickets

Ouvrez **Suivi → Affiner un besoin** dans la conversation du projet. Vous pouvez aussi déplier le pilotage d’une conversation encadrée. Une question de la conversation principale reste une question. Une proposition peut préremplir la fiche ou l’éditeur. Si la dernière proposition comprend plusieurs lignes et se termine par une demande de confirmation, ouvrez **Affiner un besoin** dans le suivi ou dans le pilotage. Quand la proposition est reconnue, vous y retrouvez son contenu sans la question finale. Vérifiez le texte retenu avant d’enregistrer. Aucun texte ne crée de ticket, ne remplace une décision et ne lance de travail à lui seul.

## Partir d’une idée ou d’un ticket

- **Idée floue.** Décrivez le problème dans **Besoin**. Par exemple, « Je perds le dossier d’export à chaque ouverture ». Le conseil en tête de la fiche évolue selon vos réponses. Précisez le résultat attendu, les limites et une façon de vérifier le résultat.
- **Besoin déjà clair.** Avec « Quand je rouvre le projet, je retrouve le dernier dossier d’export choisi pour ce projet », vous pouvez directement **Relire dans l’éditeur**. Les autres champs sont facultatifs.
- **Ticket existant.** Choisissez **Partir d’un ticket** puis vérifiez son contenu sous **Relire le ticket initial**. **Compléter dans l’éditeur** ajoute la proposition à la description. **Préparer un ticket lié** conserve le ticket initial et prépare un nouveau ticket avec un lien simple.
- **Changement de périmètre signalé par un agent.** Choisissez **Revoir le périmètre** pour le ticket concerné. Vérifiez la question et son contexte. Pour une extension indépendante, préparez un ticket lié. Pour remplacer un objectif engagé, [arrêtez le travail](suivi.md) et attendez la confirmation avant de modifier le ticket. Une pause laisse le travail engagé. La fiche ne répond pas à l’agent.

Inscrivez les **Questions ouvertes** à raison d’une par ligne. Traitez la première avec **Retenir la décision** ou **Reporter cette question**. La réponse retenue accompagne la question dans les décisions. Une question reportée rejoint les idées différées. Vous pouvez corriger ces rubriques avant la relecture.

## Vérifier une hypothèse dans le projet

Dans une session avec **Contrôle local actif**, dépliez **Explorer le projet avec un agent**. Demandez par exemple « Où les brouillons sont-ils conservés actuellement ? ». Seule la question saisie dans ce champ accompagne les consignes d’exploration. Choisissez **Explorer en lecture seule** et vérifiez le chemin du dépôt si Codex demande son accès. Un agent examine le projet dans une copie dédiée. Cette commande utilise une place d’agent et ne crée aucun ticket.

La dernière exploration et son résultat restent locaux à cette conversation et à cette source. **Interrompre l’exploration** demande un arrêt, dont la confirmation peut prendre du temps. En cas d’envoi incertain, vérifiez la conversation de l’agent et les copies du projet avant de reprendre. Pour retenir une conclusion, choisissez **Insérer le constat dans la fiche**, relisez le texte puis enregistrez. Une nouvelle exploration remplace le dernier résultat visible.

## Sauvegarder et reprendre

Après un compactage ou une interruption, **Insérer la synthèse dans le brouillon du chat** ajoute le contenu de la fiche à la saisie existante. Relisez le brouillon avant de l’envoyer. Cette commande ne l’envoie pas.

**Enregistrer la fiche** garde une copie locale dans le profil. **Mettre de côté** enregistre aussi la fiche et suspend sa préparation. Revenez dans le même projet, la même conversation et la même source de tickets, puis choisissez **Affiner un besoin → Reprendre la fiche**. Chaque combinaison conserve sa propre fiche. Une autre suggestion ne remplace pas vos notes. Relisez-la avant de l’ajouter.

Enregistrez avant de fermer. Les changements effectués depuis le dernier enregistrement peuvent être perdus. Si une autre fenêtre a modifié la fiche, copiez vos changements et rouvrez-la. Si le stockage manque de place, conservez vos notes avant de fermer.

**Abandonner la fiche → Effacer la fiche locale** permet de repartir de zéro. Les tickets déjà créés, leurs liens, l’historique de travail et les sauvegardes de contexte existantes restent en place.

## Vérifier la destination et le contenu

**Relire dans l’éditeur** enregistre la fiche et ouvre un brouillon modifiable. Relisez le titre, la description et les relations. Les décisions, questions ouvertes et idées différées renseignées figurent dans la proposition. Retirez les informations que vous ne voulez pas partager, en particulier si la destination indique GitHub. **Annuler** ferme l’éditeur en conservant la fiche. Seuls **Créer** ou **Enregistrer** écrivent le ticket dans la source indiquée.

Après confirmation, la fiche conserve la proposition de départ. Le ticket contient la version relue dans l’éditeur. Pour un autre besoin, effacez la fiche locale après avoir vérifié la création. Si le compactage après conversion est activé, la confirmation complète peut déclencher une sauvegarde de contexte et une demande de compactage.

## Découper plusieurs résultats

Si vous pouvez vérifier séparément plusieurs résultats, écrivez-les sous forme de liste dans **Besoin** ou **Résultat attendu**. Par exemple, vous pouvez distinguer l’import de contacts, la recherche et l’export CSV. La suggestion **Découpage conseillé** se fonde sur la forme du texte. Une section de critères d’acceptation identifiée comme telle ne déclenche pas de suggestion de découpage. Vérifiez qu’il s’agit bien de résultats indépendants.

La session peut aussi proposer d’elle-même un découpage. Deux formes sont reconnues.

- **Tableau de tickets.** Une colonne donne le titre, une autre le périmètre et une troisième, facultative, les prérequis. Les noms courants sont acceptés en français et en anglais. Par exemple **Ticket**, **Titre**, **Fonctionnalité** ou **Title** pour le titre. **Périmètre**, **Description**, **Objectif** ou **Scope** pour le périmètre. **Prérequis**, **Dépendances**, **Dépend de** ou **Depends on** pour les prérequis.
- **Liste numérotée.** Chaque élément commence par son titre, sur la ligne numérotée. Une ligne **Prérequis :** suit, avec si besoin une ligne **Périmètre :**. Seul le premier élément peut omettre ses prérequis. Les autres lignes de l’élément complètent sa description.

Collez cette réponse dans **Besoin** ou partez de la réponse de la racine. **Examiner le découpage** reprend alors chaque ligne ou chaque élément comme un résultat. La description contient le périmètre, puis les exemples et règles communes de la réponse sous **Contexte commun**. Les prérequis qui désignent sans ambiguïté un résultat précédent sont cochés d’avance. Un prérequis peut citer un titre, une partie de titre ou un numéro. Par exemple, « Disponibilité et tarif » coche les deux résultats correspondants, comme « 2 et 3 » ou « Ticket 1 ». « Aucun » ou un tiret laisse le résultat sans prérequis. Un prérequis non reconnu, ambigu ou qui vise un résultat suivant reste affiché sous **J’ai vérifié les prérequis non reconnus**. Tant que cette case n’est pas cochée, **Créer la sélection** reste indisponible. Cochez les bons prérequis vous-même avant de la cocher. Le mod n’importe qu’un seul découpage par texte. Si la réponse contient deux tableaux, deux listes de ce type ou un tableau et une liste, découpez à la main. Une liste numérotée sans ligne **Prérequis**, comme une liste d’exemples, reste dans le contexte commun.

1. Choisissez **Examiner le découpage**, ou **Découper en tickets** pour préparer les résultats vous-même.
2. Corrigez chaque titre et description. Les rubriques communes peuvent être reprises dans chaque description. Décochez les résultats à garder pour plus tard.
3. Choisissez les prérequis parmi tous les résultats précédents. Un même résultat peut en attendre plusieurs. Si vous décochez un prérequis, retirez aussi la dépendance ou réintégrez le prérequis. Pour changer l’ordre avant la première création, **Revenir au besoin** abandonne les modifications du découpage.
4. Vérifiez la source et le nombre affiché par **Créer la sélection**. Ce bouton écrit les résultats retenus dans l’ordre affiché. Il reste possible de revenir ensuite aux résultats non retenus.

Avec un ticket de départ, chaque résultat devient un sous-ticket. Sinon, les tickets sont reliés au premier créé. Le regroupement ne fixe aucun ordre de travail. Seuls les [prérequis](tickets.md) bloquent un lancement. **Lancer** reste une action distincte.

## Si une création s’interrompt

Les tickets marqués **Créé** sont conservés. Une erreur arrête la suite du lot. Rouvrez la fiche pour retrouver la sélection. Après un refus certain, corrigez le problème et vérifiez le nombre restant avant de choisir **Créer la sélection**.

En cas d’**écriture non confirmée**, vérifiez d’abord la source. Une réponse perdue peut cacher une création réussie.

- Si des liens sont en attente, ouvrez **Détails du projet** et vérifiez le ticket avant de lui associer les liens. Revenez dans **Suivi**, actualisez et rouvrez la fiche.
- Pour un résultat déjà créé, vérifiez son titre, sa description et ses liens puis confirmez le ticket correspondant dans la fiche. Cette confirmation n’écrit aucun nouveau ticket. Si le ticket manque dans la liste, chargez les pages suivantes. En cas de divergence, vérifiez les versions et les liens avant de poursuivre.
- Confirmez l’absence d’écriture uniquement après avoir vérifié la source. Cette action permet une nouvelle tentative manuelle.
- Pour un ticket unique retrouvé dans la source, conservez le ticket et abandonnez la fiche après vérification.

Aucune reprise ne renvoie automatiquement une demande de création. Un lot partiel ou incertain ne déclenche pas le compactage après conversion.
