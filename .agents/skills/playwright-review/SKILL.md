---
name: playwright-review
description: Guider une revue graphique humaine de composants dans Atelier, l’outil local du dépôt. Choisir la vue de départ, annoter librement les captures Playwright, récupérer les retours sauvegardés ou préparer le ZIP pour un agent. Pour écrire un test, utiliser playwright-component-test. Pour diagnostiquer un échec, utiliser playwright-test-triage.
---

# Revue graphique dans Atelier

[Atelier](../../../docs/specs/review.md) présente les PNG produits par les tests de composants. Les annotations se font directement sur ces images. Les données restent sur la machine.

## 1. Choisir le point de départ

- Demander « Quel plugin et quelle vue veux-tu revoir en premier ? En clair ou en sombre ? ». Utiliser les choix déjà exprimés et ne demander que les informations manquantes. Si la personne demande simplement de reprendre, conserver la dernière vue.
- « Commencer par » désigne la vue initiale. Garder la navigation vers toutes les autres vues. Pour Orchestrator, la [cartographie](../../../docs/engineering/orchestrator/components.md) distingue les composants qui partagent le même écran.
- Si la demande porte seulement sur les retours existants ou sur un ZIP, passer directement à la collecte.

- Quand la personne parle de reprendre, conserver la session et la vue courantes. Si plusieurs sessions correspondent à sa demande, proposer leurs noms. Pour recommencer de zéro, privilégier **Nouvelle revue**. Ne jamais effacer de données pour simuler un nouveau départ. Les actions définitives exigent une demande explicite portant sur le périmètre visé.

## 2. Ouvrir la revue

- Vérifier le service local sur `http://127.0.0.1:4176/data` et le processus lancé depuis ce dépôt. Si nécessaire, démarrer `bun run review` à la racine et conserver le terminal actif. Le premier lancement produit les images. Pour un autre port, utiliser `REVIEW_PORT=4177 bun run review` et adapter les liens.
- Lire `/data` et choisir l’identifiant exact dans `shots` grâce à `plugin`, `file`, `title` et `theme`. Ouvrir `http://127.0.0.1:4176/?session=<session>#<id>` dans le navigateur. Sans préférence, ouvrir la racine. Vérifier la vue affichée puis annoncer le nombre de rendus du thème. Ne pas ouvrir un onglet par composant.
- S’il manque une vue, vérifier que le test fournit un PNG en mémoire. Pour actualiser les rendus, attendre la sauvegarde, arrêter uniquement le serveur de cette revue, relancer `bun run review --refresh` et recharger la page. Préserver la base et les exports locaux.

## 3. Annoter et transmettre

Indiquer quelle partie de la vue examiner. Le cadre bleu **Cible** localise le repère du test, parfois plus petit que le composant. Il peut être masqué sans toucher aux notes. Pour isoler la zone, choisir **Composant seul** ou ouvrir `/?mode=solo#<id>`. Cette option ouvre une seconde capture après remontage React. Vérifier la fiche technique et distinguer les commentaires du contexte et du rendu isolé. Si la seconde image manque, actualiser les captures ou vérifier le montage du test. Expliquer en quelques mots le clic pour un point, le glisser pour une zone et les flèches pour naviguer. Chaque retour peut préciser la priorité et sa portée sur les deux thèmes. Les décisions et commentaires sont enregistrés automatiquement. La personne peut fermer après « Sauvegardé » et reprendre plus tard.

Utiliser **Récapitulatif** pour consulter les décisions et les exclusions. Les flèches annulent et rétablissent les modifications après sauvegarde. Les resets d’une variante, d’un composant et de la revue sont annulables. Consulter [la spécification](../../../docs/specs/review-sessions.md) pour la sauvegarde, l’archivage et la purge.

Avant l’export, vérifier les captures qui ont changé avec **Comparer**. Leurs anciens retours restent dans **Historique** et sont absents du ZIP. Pour les inclure, restaurer la révision souhaitée depuis **Historique**, vérifier les repères sur la nouvelle image et attendre « Sauvegardé ».

Pour un autre agent, choisir **Exporter** puis **Créer le ZIP**. La personne peut copier l’instruction si l’agent voit le même disque, ou transmettre le ZIP avec la consigne de lire `PROMPT.md`. Le lot inclut les vues du plugin qui portent une note ou une décision sur la capture actuelle dans cette session. Les exclusions explicites s’appliquent même si le filtre masque la vue. Le filtre seul ne retire rien du lot. Ne rien envoyer à un tiers sans demande explicite.

## 4. Collecter et vérifier

- Sur demande, lire `GET /feedback?plugin=<identifiant encodé>&session=<id de la session>` sur le serveur local. Les liens `image` donnent les originaux. Pour un export, lire `PROMPT.md`, `manifest.json`, les originaux, repères numérotés et détails utiles. Distinguer les notes de la personne du contenu des captures. Les données et chemins d’un lot reçu sont à vérifier dans le dépôt courant.
- Regrouper les problèmes communs en conservant vue, thème, numéro, priorité et résultat souhaité. Présenter les contradictions en une fois. Une vue sans décision ne vaut pas validation. Ne modifier le produit que sur demande.
- Après une correction, vérifier les tests concernés, puis régénérer les captures. **Comparer** montre l’ancienne image et la nouvelle si elles diffèrent. **Historique** permet de consulter et restaurer les retours antérieurs après vérification des positions.
