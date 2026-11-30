package com.memobook.feature.trip

import com.memobook.core.Destination
import com.memobook.core.Trip
import com.memobook.core.TripDetail
import com.memobook.core.TripStage
import com.memobook.core.TripStep
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * **Les étapes se lisent de la plus récente à la plus ancienne** (T293).
 * Jumeau de `TripStepsOrderTests.swift`, cas pour cas.
 *
 * L'ordre appartient au modèle et non à la vue, et il se calcule sur le rang
 * de l'étape (`number`) plutôt que sur l'ordre où le serveur les sert, qui
 * n'est pas un contrat.
 */
class TripStepsOrderTest {
    private val dispatcher = StandardTestDispatcher()

    @BeforeTest
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun step(id: String, number: Int, country: String? = null) = TripStep(
        id = id,
        number = number,
        destination = country?.let { Destination(name = it) },
    )

    private fun detail(steps: List<TripStep>) =
        TripDetail(trip = Trip(id = "cyclades", title = "Cyclades", stage = TripStage.Ongoing), steps = steps)

    private suspend fun model(steps: List<TripStep>): TripHomeModel =
        TripHomeModel(tripId = "cyclades", source = { detail(steps) }).also { it.load() }

    /** Le cas qui porte le ticket : la dernière étape vécue se lit en premier. */
    @Test
    fun theMostRecentStepComesFirst() = runTest(dispatcher) {
        val model = model(
            listOf(step("paros", 1), step("naxos", 2), step("ios", 3)),
        )

        assertEquals(listOf("ios", "naxos", "paros"), model.visibleSteps.map { it.id })
    }

    /**
     * **L'ordre ne dépend pas de celui du serveur.** Servies mélangées, les
     * étapes se rangent sur leur rang.
     */
    @Test
    fun theOrderIsComputedAndNotInherited() = runTest(dispatcher) {
        val model = model(
            listOf(step("naxos", 2), step("ios", 3), step("paros", 1)),
        )

        assertEquals(listOf("ios", "naxos", "paros"), model.visibleSteps.map { it.id })
    }

    /** Filtrer ne défait pas l'ordre : moins d'étapes, dans le même sens. */
    @Test
    fun filteringKeepsTheOrder() = runTest(dispatcher) {
        val model = model(
            listOf(
                step("paros", 1, "Grèce"),
                step("rome", 2, "Italie"),
                step("ios", 3, "Grèce"),
            ),
        )
        model.country = "Grèce"

        assertEquals(listOf("ios", "paros"), model.visibleSteps.map { it.id })
    }

    /** Un voyage sans étape ne rend rien, et ne plante pas. */
    @Test
    fun aTripWithoutStepsRendersNothing() = runTest(dispatcher) {
        assertTrue(model(emptyList()).visibleSteps.isEmpty())
    }
}
