package com.memobook.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * **Le rail des jours met en avant l'étape qu'on lit** (T294).
 *
 * La règle est seule testable sans écran : le dessin, lui, se juge à l'œil.
 * Jumeau de `TripDayRailTests.swift`, cas pour cas.
 */
class TripDayRailTest {
    private fun marks(tops: List<Double>): List<TripDayRail.Mark> =
        tops.mapIndexed { index, top -> TripDayRail.Mark("step-${index + 1}", top) }

    @Test
    fun `sans etape le rail ne montre rien`() {
        assertNull(TripDayRail.active(emptyList(), crossing = 100.0))
    }

    @Test
    fun `la premiere est en avant tant que rien n'a franchi la ligne`() {
        // À l'ouverture, la photo occupe le haut et toutes les étapes sont
        // dessous. Un rail qui n'indiquerait rien se lirait comme cassé.
        assertEquals("step-1", TripDayRail.active(marks(listOf(420.0, 700.0, 980.0)), crossing = 100.0))
    }

    @Test
    fun `c'est celle qu'on lit et non la suivante`() {
        // Deux étapes sont passées au-dessus de la ligne : c'est la dernière
        // des deux qu'on est en train de lire.
        assertEquals("step-2", TripDayRail.active(marks(listOf(-300.0, 40.0, 360.0)), crossing = 100.0))
    }

    @Test
    fun `une etape pile sur la ligne compte comme lue`() {
        // La borne est fermée : une étape dont le haut touche la ligne est
        // déjà celle qu'on lit, sinon le rail hésiterait d'un pixel.
        assertEquals("step-2", TripDayRail.active(marks(listOf(-200.0, 100.0)), crossing = 100.0))
    }

    @Test
    fun `la derniere reste en avant en bas du recit`() {
        // Tout est passé au-dessus : on lit la fin, et le rail le dit.
        assertEquals("step-3", TripDayRail.active(marks(listOf(-900.0, -600.0, -220.0)), crossing = 100.0))
    }

    @Test
    fun `l'ordre des reperes n'est pas suppose`() {
        // La vue peut les mesurer dans le désordre, un filtre peut les
        // réordonner : la règle trie plutôt que de faire confiance.
        val desordre = listOf(
            TripDayRail.Mark("c", 360.0),
            TripDayRail.Mark("a", -300.0),
            TripDayRail.Mark("b", 40.0),
        )

        assertEquals("b", TripDayRail.active(desordre, crossing = 100.0))
    }

    @Test
    fun `une seule etape est toujours celle qu'on lit`() {
        assertEquals("step-1", TripDayRail.active(marks(listOf(900.0)), crossing = 100.0))
        assertEquals("step-1", TripDayRail.active(marks(listOf(-900.0)), crossing = 100.0))
    }
}
