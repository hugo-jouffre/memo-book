package com.memobook.core

/**
 * **Ce que l'icône de connexion de l'accueil raconte** (T329, Hugo,
 * 09/12/2026) — à gauche de la photo de profil, à la place du bandeau qui
 * s'ouvrait sous la salutation. Jumeau de `HomeConnection.swift`.
 *
 * `null`, c'est le cas ordinaire : tout va bien, et rien ne le dit. Un vocal
 * envoyé avec du réseau n'y passe donc jamais.
 *
 * ⚠️ **Barrée seulement si le réseau manque.** Un tour qui attend pendant que
 * le réseau est debout attend le serveur (T318) : le bandeau annonçait alors
 * « Ta connexion internet est interrompue », et c'était faux.
 */
sealed interface HomeConnection {
    /** Pas de réseau, et ce qui attend sur le téléphone — zéro, souvent. */
    data class Offline(val waiting: Int) : HomeConnection

    /** Le réseau est là, il reste des messages à faire arriver. */
    data class CatchingUp(val waiting: Int) : HomeConnection

    /** Tout est rentré dans l'ordre. Deux secondes, puis l'icône s'en va. */
    data object Restored : HomeConnection

    /** Le chiffre du petit cercle, ou `null` quand rien n'attend. */
    val badge: String?
        get() {
            val count = when (this) {
                is Offline -> waiting
                is CatchingUp -> waiting
                Restored -> 0
            }
            return if (count <= 0) null else if (count > 99) "99+" else "$count"
        }

    /**
     * Ce qu'on lit en touchant l'icône, la partie qui compte entre `**`.
     *
     * La file porte des vocaux, des textes et des photos : on dit « message »,
     * jamais « vocal » (T170).
     */
    val message: String
        get() = when (this) {
            is Offline -> when {
                waiting <= 0 ->
                    "**Tu es hors ligne.** Tu peux relire tes récits et continuer à raconter\u00A0: tout est gardé sur ton téléphone."
                waiting == 1 ->
                    "**Tu es hors ligne.** Ton message est gardé sur ton téléphone, et partira dès que la connexion reviendra."
                else ->
                    "**Tu es hors ligne.** Tes $waiting messages sont gardés sur ton téléphone, et partiront dès que la connexion reviendra."
            }
            is CatchingUp ->
                if (waiting <= 1) {
                    "**Ton message est en route.** Il reste gardé sur ton téléphone tant qu’il n’est pas arrivé."
                } else {
                    "**Tes $waiting messages sont en route.** Ils restent gardés sur ton téléphone tant qu’ils ne sont pas arrivés."
                }
            Restored -> "**Tu es bien en ligne.**"
        }

    /** Le même message sans son balisage : ce que TalkBack lit sur l'icône. */
    val spokenMessage: String get() = message.replace("**", "")

    companion object {
        /** Combien de temps le vert reste à l'écran. */
        const val RESTORED_MS = 2_000L

        fun of(isOnline: Boolean, waiting: Int, isRestored: Boolean): HomeConnection? = when {
            !isOnline -> Offline(waiting)
            waiting > 0 -> CatchingUp(waiting)
            isRestored -> Restored
            else -> null
        }
    }
}
