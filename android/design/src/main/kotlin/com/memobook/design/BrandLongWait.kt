package com.memobook.design

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import com.memobook.core.LongWait
import kotlinx.coroutines.delay

/**
 * Tient le compte d'une attente, et rend ce qu'il faut lire — `null` tant qu'il
 * n'y a rien à dire. Voir [LongWait] pour la règle (T331).
 *
 * Une autre attente — ou la même qui change d'objet — se recompte.
 */
@Composable
fun rememberLongWaitMessage(isWaiting: Boolean, message: String? = null): String? {
    var spoken by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(isWaiting, message) {
        spoken = null
        if (!isWaiting) return@LaunchedEffect
        delay(LongWait.longAfter)
        spoken = LongWait.Long.message(message)
        delay(LongWait.veryLongAfter - LongWait.longAfter)
        spoken = LongWait.VeryLong.message(message)
    }
    return if (isWaiting) spoken else null
}

/**
 * Le **mot** d'une attente qui dure. Jumeau de `BrandLongWait.swift`.
 *
 * Rien pendant quatre secondes, puis une ligne de texte. À poser à côté d'une
 * roue ; un [BrandButton] en chargement le fait déjà tout seul, et un écran en
 * barres d'attente passe par [BrandScreenLongWait].
 *
 * @param message ce qu'on attend, si l'écran le sait. `null` donne le mot commun.
 * @param announces TalkBack l'entend au moment où il paraît. À couper là où
 *   plusieurs attentes se ressemblent côte à côte — les bulles d'un fil —, qui
 *   le diraient en chœur.
 */
@Composable
fun BrandLongWait(
    modifier: Modifier = Modifier,
    isWaiting: Boolean = true,
    message: String? = null,
    color: Color = MemoBookColor.inkMuted,
    announces: Boolean = true,
) {
    val spoken = rememberLongWaitMessage(isWaiting, message) ?: return
    BrandText(
        spoken,
        MemoBookFont.caption,
        modifier.announcedWhen(announces),
        color = color,
        textAlign = TextAlign.Center,
    )
}

/**
 * Le mot d'une attente, posé en bas d'un écran dont les valeurs ne sont pas
 * encore arrivées — le `.brandLongWait(_:)` d'iOS, ici un enfant de la `Box` de
 * l'écran, à poser en dernier.
 *
 * Par-dessus et non dans la page : rien ne bouge quand il paraît, ni quand la
 * page se remplit. Il ne prend aucun geste.
 *
 * @param clearance la place à laisser sous lui, pour un écran qui a un bouton
 *   en pied. La barre de navigation du système est à l'appelant.
 */
@Composable
fun BoxScope.BrandScreenLongWait(
    isWaiting: Boolean,
    modifier: Modifier = Modifier,
    message: String? = null,
    clearance: Dp = MemoBookSpacing.m,
    announces: Boolean = true,
) {
    val spoken = rememberLongWaitMessage(isWaiting, message)
    // Le mot reste lisible pendant qu'il s'efface.
    val retained = remember { arrayOfNulls<String>(1) }
    spoken?.let { retained[0] = it }
    AnimatedVisibility(
        visible = spoken != null,
        modifier = modifier.align(Alignment.BottomCenter),
        enter = fadeIn(tween(FADE_MS)),
        exit = fadeOut(tween(FADE_MS)),
    ) {
        val shape = RoundedCornerShape(MemoBookSpacing.largeCornerRadius)
        BrandText(
            retained[0].orEmpty(),
            MemoBookFont.label,
            Modifier
                .padding(horizontal = MemoBookSpacing.screenMargin)
                .padding(bottom = clearance)
                .brandShadow(MemoBookShadow.Raised, shape)
                .background(MemoBookColor.surface, shape)
                .padding(horizontal = MemoBookSpacing.s, vertical = MemoBookSpacing.snug)
                .announcedWhen(announces),
            textAlign = TextAlign.Center,
        )
    }
}

/** Une région vivante **polie** : elle ne coupe pas la lecture en cours. */
private fun Modifier.announcedWhen(announces: Boolean): Modifier =
    if (announces) semantics { liveRegion = LiveRegionMode.Polite } else this

private const val FADE_MS = 250
