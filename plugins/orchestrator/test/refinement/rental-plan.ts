// Reply observed from a real model when asked how to implement a bicycle rental quote.
export const rentalPlan =
  "Je propose de découper la mise en œuvre en **quatre tickets**, avec une base commune pour garantir que le planning et la facturation utilisent les mêmes règles.\n\n| Ticket | Périmètre | Prérequis |\n|---|---|---|\n| Valider une période de location | Calculer la durée, exclure le retour et refuser les durées nulles ou négatives | Aucun |\n| Vérifier la disponibilité d’un vélo | Détecter les chevauchements du même vélo et autoriser les locations consécutives | Période |\n| Calculer le tarif d’une location | Calculer le brut, la remise et le total en centimes, avec l’arrondi convenu | Période |\n| Produire un devis de location | Vérifier la disponibilité puis fournir le détail du tarif ou refuser le devis | Disponibilité et tarif |\n\nLa disponibilité et la tarification pourront être développées et vérifiées en parallèle après le premier ticket.\n\n### Exemples de validation\n\n| Situation | Résultat attendu |\n|---|---|\n| Départ et retour le même jour | Refus |\n| 7 jours à 20 € | 140 € brut, 14 € de remise, **126 € total** |\n\n**Hors périmètre pour cette version** : enregistrement de réservations, modification du planning, paiement et interface graphique.\n"

// The same proposal written as a numbered list, a form models also use for a split.
export const rentalList = [
  "Je propose de découper la mise en œuvre en **quatre tickets**.",
  "",
  "1. **Valider une période de location**",
  "   - Périmètre : calculer la durée, exclure le retour et refuser les durées nulles ou négatives",
  "   - Prérequis : aucun",
  "2. **Vérifier la disponibilité d’un vélo**",
  "   - Périmètre : Détecter les chevauchements du même vélo et autoriser les locations consécutives",
  "   - Prérequis : ticket 1",
  "3. **Calculer le tarif d’une location**",
  "   - Périmètre : calculer le brut, la remise et le total en centimes, avec l’arrondi convenu",
  "   - Prérequis : Période",
  "4. **Produire un devis de location**",
  "   - Périmètre : vérifier la disponibilité puis fournir le détail du tarif ou refuser le devis",
  "   - Prérequis : 2 et 3",
  "",
  "### Exemples de validation",
  "",
  "1. Départ et retour le même jour : refus.",
  "2. 7 jours à 20 € : 140 € brut, 14 € de remise, **126 € total**.",
  "",
  "**Hors périmètre pour cette version** : enregistrement de réservations, paiement et interface graphique.",
].join("\n")
