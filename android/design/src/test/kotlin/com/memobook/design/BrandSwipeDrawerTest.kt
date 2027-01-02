package com.memobook.design

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** L'élastique du tiroir (T342) : après l'ouverture, jamais avant la carte. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [36])
class BrandSwipeDrawerTest {
    @get:Rule
    val rule = createComposeRule()

    /** Une action : 44 de bouton, 8 de chaque côté. */
    private val open = MemoBookSpacing.minimumTapTarget.value + MemoBookSpacing.xs.value * 2

    private val card get() = rule.onNodeWithTag("card")
    private val left get() = card.getUnclippedBoundsInRoot().left.value

    private fun show() {
        rule.setContent {
            BrandSwipeDrawer(
                listOf(BrandSwipeAction(R.drawable.icon_cross, Color.Red, "Retirer") {}),
                Modifier.width(300.dp),
            ) { Box(it.testTag("card").fillMaxWidth().height(60.dp)) }
        }
    }

    /** Le plus à gauche où la carte passe, le temps que tout se pose. */
    private fun farthest(): Float {
        var far = left
        repeat(90) {
            rule.mainClock.advanceTimeByFrame()
            far = minOf(far, left)
        }
        return far
    }

    @Test
    fun pulledTooFarItResistsThenComesBack() {
        show()
        card.performTouchInput {
            down(Offset(width * 0.95f, centerY))
            repeat(12) { moveBy(Offset(-width * 0.06f, 0f), 50) }
        }
        rule.waitForIdle()
        val held = left
        assertTrue(held < -open - 5, "la carte suit le doigt au-delà du tiroir : $held")
        assertTrue(held > -300 * 0.6f, "mais elle résiste : $held")

        card.performTouchInput {
            advanceEventTime(300)
            up()
        }
        rule.waitForIdle()
        assertEquals(-open, left, 0.6f)
    }

    @Test
    fun flungOpenItPassesTheStopThenSettles() {
        show()
        rule.mainClock.autoAdvance = false
        card.performTouchInput {
            down(Offset(width * 0.9f, centerY))
            repeat(5) { moveBy(Offset(-width * 0.06f, 0f), 12) }
            up()
        }
        val far = farthest()
        assertTrue(far < -open - 2, "l'élan dépasse l'arrêt : $far")
        assertEquals(-open, left, 0.6f)
    }

    @Test
    fun flungClosedItStopsAtTheCard() {
        show()
        card.performTouchInput {
            down(Offset(width * 0.9f, centerY))
            repeat(5) { moveBy(Offset(-width * 0.06f, 0f), 12) }
            up()
        }
        rule.waitForIdle()
        assertEquals(-open, left, 0.6f)

        rule.mainClock.autoAdvance = false
        card.performTouchInput {
            down(Offset(width * 0.4f, centerY))
            repeat(5) { moveBy(Offset(width * 0.06f, 0f), 12) }
            up()
        }
        var right = left
        repeat(90) {
            rule.mainClock.advanceTimeByFrame()
            right = maxOf(right, left)
        }
        assertEquals(0f, right, 0.6f)
        assertEquals(0f, left, 0.6f)
    }

    @Test
    fun aClosedCardDoesNotPullToTheRight() {
        show()
        card.performTouchInput {
            down(center)
            repeat(5) { moveBy(Offset(width * 0.06f, 0f), 50) }
        }
        rule.waitForIdle()
        assertEquals(0f, left, 0.6f)
    }

    @Test
    fun theResistanceReadsBothWays() {
        assertEquals(0f, rubberBand(0f, 300f))
        assertEquals(40f, rubberBand(rubberBandInverse(40f, 300f), 300f), 0.01f)
        assertTrue(rubberBand(10_000f, 300f) < 300f)
    }
}
