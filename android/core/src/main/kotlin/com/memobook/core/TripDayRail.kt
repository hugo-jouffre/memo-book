package com.memobook.core

/**
 * **Le rail des jours**, à droite de l'accueil d'un voyage (T294). Jumeau de
 * `TripDayRail.swift`.
 *
 * Il se lit, il ne se touche pas (Hugo, 30/11/2026) : une colonne de repères
 * qui dit où l'on en est dans le voyage pendant qu'on fait défiler les
 * étapes. Le toucher demanderait 48 dp par jour, donc un rail large, sur un
 * écran où la place appartient au récit.
 *
 * Ce fichier ne porte que la **règle** : quelle étape le rail met en avant,
 * d'après les positions que la vue a mesurées. Le dessin appartient aux deux
 * apps, la règle leur est commune — et c'est la seule partie qui se teste
 * sans écran.
 */
object TripDayRail {
    /**
     * Un repère du rail : une étape, et la position de son haut dans le
     * repère du défilement. Négatif quand l'étape est déjà passée au-dessus.
     */
    data class Mark(val id: String, val top: Double)

    /**
     * **L'étape que le rail met en avant**, ou `null` quand il n'y en a
     * aucune.
     *
     * La règle : la **dernière** étape dont le haut est passé au-dessus de la
     * ligne de lecture. C'est celle qu'on est en train de lire, et non la
     * première qui dépasse en bas de l'écran.
     *
     * ⚠️ **Tant que rien n'a franchi la ligne, c'est la première étape qui
     * est en avant**, et non aucune. À l'ouverture de l'écran, la photo
     * occupe le haut et la première étape est encore dessous : un rail qui
     * n'indiquerait rien jusqu'au premier défilement se lirait comme un rail
     * cassé.
     *
     * ⚠️ **L'ordre des repères n'est pas supposé.** La vue les mesure dans
     * l'ordre où elle les dessine, mais un filtre ou un tri peut les lui
     * donner autrement ; on trie donc ici plutôt que de faire confiance.
     */
    fun active(marks: List<Mark>, crossing: Double): String? {
        val ordonnes = marks.sortedBy { it.top }
        val premier = ordonnes.firstOrNull() ?: return null
        return ordonnes.lastOrNull { it.top <= crossing }?.id ?: premier.id
    }
}
