/** Interactions saisies à la main (historique d'interaction) ; les autres types d'événements décrivent les modifications des fiches */
export const interactionKinds = ["note", "call", "email", "meeting", "visit"] as const;

/** Types affichés dans l'historique d'interaction : saisies manuelles et publications des liens ajoutés */
export const interactionHistoryKinds = [...interactionKinds, "publication"] as const;
