package com.memobook.core

import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/**
 * **Un chargement long s'explique, partout** (T331, Hugo, 09/12/2026). Le
 * jumeau de `LongWait.swift`.
 *
 * Une roue qui tourne dit « ça travaille » ; au bout de quelques secondes,
 * elle ne dit plus rien. Trois temps, les mêmes pour toute l'app :
 *
 * - **moins de 4 s** : rien. Un mot qui paraît puis s'en va aussitôt clignote,
 *   et ferait passer pour lent ce qui ne l'est pas ;
 * - **à 4 s** : le mot de l'attente — celui de l'écran s'il en a un plus
 *   précis, sinon [LongWaitCopy.moment] ;
 * - **à 15 s** : [LongWaitCopy.veryLong], partout le même.
 *
 * Les écrans ne comptent pas eux-mêmes : `BrandButton` et `BrandLongWait`
 * (`:design`) le font pour eux.
 */
enum class LongWait {
    Short,
    Long,
    VeryLong,
    ;

    /**
     * Ce qu'on lit à ce moment de l'attente, ou `null` s'il n'y a rien à dire.
     *
     * @param specific le mot de l'écran, quand il sait ce qu'on attend.
     */
    fun message(specific: String? = null): String? = when (this) {
        Short -> null
        Long -> specific ?: LongWaitCopy.moment
        VeryLong -> LongWaitCopy.veryLong
    }

    companion object {
        val longAfter: Duration = 4.seconds
        val veryLongAfter: Duration = 15.seconds

        fun after(elapsed: Duration): LongWait = when {
            elapsed >= veryLongAfter -> VeryLong
            elapsed >= longAfter -> Long
            else -> Short
        }
    }
}

/** Les mots de l'attente, au même endroit pour qu'ils se ressemblent. */
object LongWaitCopy {
    const val moment = "Encore un instant…"
    const val veryLong = "C’est plus long que prévu, on continue."

    /**
     * « S'abonner » et « Restaurer mes achats » : c'est le store qu'on attend.
     * **Le seul mot qui diffère d'iOS**, qui nomme l'App Store.
     */
    const val store = "On attend Google Play…"

    /**
     * **Seulement une fois la carte acceptée** — pendant la saisie, il n'y a
     * encore aucun paiement à confirmer.
     */
    const val payment = "On confirme ton paiement…"

    fun photos(count: Int): String = if (count > 1) "Tes photos partent…" else "Ta photo part…"
}
