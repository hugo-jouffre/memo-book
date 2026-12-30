package com.memobook.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** L'icône de connexion de l'accueil (T329). Jumeau de `HomeConnectionTests.swift`. */
class HomeConnectionTest {
    @Test
    fun nothingShowsWhenAllIsWell() {
        assertNull(HomeConnection.of(isOnline = true, waiting = 0, isRestored = false))
    }

    @Test
    fun onlyAMissingNetworkIsOffline() {
        assertEquals(HomeConnection.Offline(0), HomeConnection.of(isOnline = false, waiting = 0, isRestored = false))
        assertEquals(HomeConnection.Offline(2), HomeConnection.of(isOnline = false, waiting = 2, isRestored = true))
        assertEquals(
            HomeConnection.CatchingUp(2),
            HomeConnection.of(isOnline = true, waiting = 2, isRestored = false),
            "Le réseau est là : c'est le serveur qu'on attend (T318).",
        )
    }

    @Test
    fun greenWaitsForTheLastMessage() {
        assertEquals(HomeConnection.CatchingUp(1), HomeConnection.of(isOnline = true, waiting = 1, isRestored = true))
        assertEquals(HomeConnection.Restored, HomeConnection.of(isOnline = true, waiting = 0, isRestored = true))
    }

    @Test
    fun theBadgeCountsOnlyWhatWaits() {
        assertNull(HomeConnection.Offline(0).badge)
        assertEquals("3", HomeConnection.Offline(3).badge)
        assertEquals("99+", HomeConnection.CatchingUp(120).badge)
        assertNull(HomeConnection.Restored.badge)
    }

    @Test
    fun everyMessageSpeaksWithoutItsMarkup() {
        val all = listOf(
            HomeConnection.Offline(0), HomeConnection.Offline(1), HomeConnection.Offline(3),
            HomeConnection.CatchingUp(1), HomeConnection.CatchingUp(3), HomeConnection.Restored,
        )
        for (connection in all) {
            assertTrue(connection.message.contains("**"), "$connection : rien n'est mis en avant.")
            assertFalse(connection.spokenMessage.contains("*"), "$connection : TalkBack lirait des étoiles.")
            assertFalse(connection.message.contains("vocal"), "La file porte aussi des textes et des photos.")
        }
        assertTrue(HomeConnection.Offline(1).message.contains("Ton message"))
        assertTrue(HomeConnection.Offline(5).message.contains("Tes 5 messages"))
    }
}
