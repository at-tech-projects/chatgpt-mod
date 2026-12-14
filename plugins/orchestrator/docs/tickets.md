# Gérer les tickets d’un projet

Dans la barre latérale, ouvrez le menu **…** du projet ou son menu contextuel, puis **Mods › Détails du projet**. La bibliothèque s’ouvre en plein écran dans son propre onglet, ou dans un panneau latéral si les onglets sont indisponibles. Elle affiche le projet de la ligne choisie, même si un autre chat est actif. L’ouverture ne crée aucun chat et n’envoie pas votre brouillon.

## Retrouver un ticket et sa session

- **Tickets** affiche le **Tableau** de la source configurée. Passez à **Liste** pour comparer les étapes, les agents et la dernière activité. La recherche et les filtres portent sur les tickets chargés. Si la liste est partielle, choisissez **Charger plus de tickets**.
- Ouvrez une carte ou une ligne. Pour examiner un ticket lié, cliquez sur son titre, puis utilisez **Retour au ticket**. **Échap** ferme la fiche et conserve vos filtres. La fenêtre mémorise l’affichage, la recherche et la position pour cette vue et cette source.
- **Ouvrir une session de pilotage** rejoint en priorité la session connue du ticket. À défaut, Orchestrator utilise la session suivie active du projet ou crée une discussion **Pilotage du projet**. Vérifiez le titre dans **Suivi**. Le lancement, les lots et les décisions se font dans la conversation encadrée.
- **Sessions** retrouve les conversations suivies du projet. **Nouvelle session** crée une discussion encadrée et demande au modèle la prochaine décision utile. Si le projet a plusieurs dossiers racines, choisissez le bon dans **Nouveau chat** et activez **Orchestrator**.

## Utiliser l’éditeur visuel Markdown

1. Choisissez **Nouveau ticket** ou le crayon **Modifier le ticket**. Vérifiez la source. Seul le **Titre** est obligatoire.
2. Dans **Description**, saisissez du texte ou collez du Markdown. La mise en forme apparaît directement dans l’éditeur. Par exemple, collez `- [ ] Vérifier le résultat` pour obtenir une tâche à cocher. La description est enregistrée en Markdown, quelle que soit la source.
3. Sélectionnez du texte pour afficher la barre **Mise en forme**. Choisissez **Gras**, **Italique**, **Titre**, **Liste**, **Tâche** ou **Code**. **Tableau** insère un tableau à deux colonnes. **Échap** masque la barre.
4. Pour ajouter un lien, choisissez **Lien**, saisissez une adresse HTTP ou HTTPS, puis **Appliquer**. Pour le retirer en gardant le texte, sélectionnez-le puis choisissez **Lien › Délier**. L’éditeur affiche le HTML comme du texte et ne charge pas les images distantes.

## Joindre une capture ou un fichier

Collez une capture dans **Description**, déposez-y des fichiers ou choisissez **Joindre un fichier**. Vous pouvez en sélectionner plusieurs. Si vous copiez des fichiers et du texte ensemble, seuls les fichiers sont joints. Collez le texte séparément.

- Les fichiers doivent être non vides et peser au total **750 Ko maximum par ticket**. Le profil dispose aussi d’un quota partagé entre projets, brouillons et journaux.
- Les images PNG, JPEG, GIF et WebP ont un aperçu. Cliquez sur un nom pour télécharger le fichier. Dans l’éditeur, la croix à côté du nom le retire de la fiche après enregistrement.
- Les pièces jointes restent en clair dans le profil local. Elles ne sont ni publiées sur GitHub ni envoyées aux agents. Décrivez dans le ticket ce que les agents doivent vérifier.

## Relier des tickets et définir les prérequis

Dans **Relations**, utilisez le champ unique **Rechercher un ticket à lier**. Saisissez une partie du titre, sans vous soucier des accents ou des majuscules, ou le numéro exact avec ou sans `#`. **Charger plus de tickets** conserve votre recherche. Choisissez un résultat, puis son rôle.

| Rôle            | Effet                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| **Parent**      | Regroupe le ticket sous un seul parent. **Remplacer le parent** change ce regroupement sans imposer d’ordre.   |
| **Prérequis**   | Le ticket choisi doit être terminé en premier. Sa fiche regroupe sous **Bloque** les tickets qui en dépendent. |
| **Lien simple** | Affiche chaque ticket dans les **Tickets liés** de l’autre, sans imposer d’ordre.                              |

Par exemple, si la publication attend une migration, ouvrez le ticket de publication, cherchez la migration et choisissez **Prérequis**. Si la migration est déjà le parent, vous pouvez aussi lui donner ce rôle. La fiche indique alors **Prérequis (dont le parent)**.

**Changer de ticket** revient aux résultats. **Déjà lié** empêche d’ajouter deux fois le même rôle. La croix retire uniquement la relation correspondante. Si l’éditeur signale une boucle de parenté ou de dépendance, retirez le lien en cause avant d’enregistrer.

Chaque prérequis, même indirect, doit avoir passé les tests et la revue pour sa version actuelle dans une session connue du profil. Fermer, archiver ou valider la seule spécification ne suffit pas. Dans **Préparer un lot**, les tickets bloqués ne sont pas sélectionnables. **Lancer les tickets prêts** les laisse aussi de côté.

Une fois les prérequis terminés, lancez le ticket sans fusion préalable. Sa branche part de la branche de départ du dépôt et reçoit la révision approuvée par la revue de chaque prérequis. Par exemple, si **Devis** attend **Tarif** et **Disponibilité**, sa copie contient le code des deux. Votre copie principale du dépôt n’est ni extraite ni modifiée. Un prérequis déjà intégré à la branche de départ est simplement ignoré. Si les révisions des prérequis se contredisent sur un même fichier, le lancement s’arrête sans créer de copie. Le [suivi](suivi.md#le-lancement-est-bloqué) indique alors comment reprendre.

La revue ne fusionne aucune branche dans votre copie principale. Utilisez [Intégrer](suivi.md#intégrer-un-ticket-terminé) quand vous êtes prêt.

## Garder un brouillon ou enregistrer

- **Garder un brouillon** conserve le formulaire, les relations et les fichiers dans le profil local. Utilisez **Remplacer le brouillon** pour le mettre à jour avant de quitter. Les dernières modifications non sauvegardées seront perdues à la fermeture.
- Pour **Reprendre le brouillon**, rouvrez le même ticket ou **Nouveau ticket** dans le même projet et la même source. Si la version a changé, dépliez **Comparer les descriptions** avant de reprendre. **Effacer le brouillon** supprime la copie locale du formulaire.
- **Créer** ou **Enregistrer** valide la fiche. Sur GitHub, vérifiez le dépôt avant **Créer sur GitHub** ou **Enregistrer sur GitHub**. La source conserve le titre, la description et l’état. Les relations, fichiers, brouillons et archives restent propres au profil, au projet et à la source.
- Si le ticket est en cours, attendez la fin du travail ou [arrêtez-le](suivi.md) avant de changer ses relations ou ses fichiers. Modifier la description peut bloquer la suite du travail sur l’ancienne version.

## Retirer du suivi et restaurer

Dans la fiche ou en bas du formulaire de modification, choisissez la corbeille rouge **Retirer du suivi**. Si le travail est engagé, attendez sa fin ou son arrêt confirmé. Vérifiez le titre. **Annuler** vous rend la main sans perdre votre saisie. **Retirer** archive le ticket et abandonne les modifications non enregistrées.

Le ticket disparaît des vues courantes de ce profil. Il reste dans sa source et conserve ses relations, ses fichiers et son historique. Pour annuler le retrait, cliquez sur **Restaurer** dans la fiche encore ouverte ou retrouvez-la dans **Tickets › Voir les archives**. **Voir les tickets** ramène à la liste courante.

Pour fermer ou rouvrir le ticket dans sa source, cochez ou décochez **Ticket fermé**, puis enregistrez. Sur GitHub, cette modification est visible par les autres utilisateurs du dépôt. Aucune de ces commandes ne supprime définitivement le ticket.

## Récupérer une sauvegarde interrompue

Si la version ou les liens ont changé, gardez un brouillon et rouvrez le ticket pour comparer. En cas d’**Écriture non confirmée**, vérifiez la source avant de recommencer. Le formulaire bloque un second envoi, même après actualisation.

Si **Sauvegarde des liens en attente** apparaît, ouvrez **Détails du projet › Tickets** et choisissez **Actualiser**. Vérifiez le ticket dans la source. Si un seul ticket correspond et que c’est le bon, choisissez **Associer les liens et fichiers à ce ticket**. **Abandonner la sauvegarde locale…** oublie les relations et fichiers en attente et laisse le ticket intact dans la source. Vérifiez les prérequis avant de lancer le travail.

[Configurer le projet et examiner les copies de travail](projet.md) · [Piloter depuis la discussion](interface.md)
