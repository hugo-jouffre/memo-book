package com.memobook.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.seconds

/** L'attente qui s'explique (T331) — le jumeau de `LongWaitTests.swift`, cas pour cas. */
class LongWaitTest {
    /** Une attente ordinaire ne fait paraître aucun mot. */
    @Test
    fun aShortWaitStaysSilent() {
        assertNull(LongWait.after(Duration.ZERO).message())
        assertNull(LongWait.after(3_999.milliseconds).message(LongWaitCopy.store))
    }

    @Test
    fun aLongWaitSpeaks() {
        assertEquals("Encore un instant…", LongWait.after(4.seconds).message())
        assertEquals("Encore un instant…", LongWait.after(14_999.milliseconds).message())
    }

    /** Le mot de l'écran passe devant le mot commun. */
    @Test
    fun theScreenKnowsBetter() {
        assertEquals("On confirme ton paiement…", LongWait.after(4.seconds).message(LongWaitCopy.payment))
    }

    /** Passé quinze secondes, tout le monde dit la même chose. */
    @Test
    fun aVeryLongWaitSaysSo() {
        val expected = "C’est plus long que prévu, on continue."
        assertEquals(expected, LongWait.after(15.seconds).message())
        assertEquals(expected, LongWait.after(60.seconds).message(LongWaitCopy.store))
    }

    @Test
    fun onePhotoIsNotSeveral() {
        assertEquals("Ta photo part…", LongWaitCopy.photos(1))
        assertEquals("Tes photos partent…", LongWaitCopy.photos(3))
    }
}
