package com.memobook.feature.trip

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.memobook.core.TripStep
import com.memobook.design.BrandText
import com.memobook.design.MemoBookColor
import com.memobook.design.MemoBookFont
import com.memobook.design.MemoBookSpacing
import kotlin.math.max

/**
 * **Le rail des jours**, à droite de l'accueil d'un voyage (T294,
 * 30/11/2026). Jumeau de `TripDayRailView.swift`.
 *
 * Il se lit, il ne se touche pas (Hugo, 30/11/2026) : il dit où l'on en est
 * dans le voyage pendant qu'on fait défiler les étapes.
 *
 * ⚠️ **Un curseur, et non un cran par étape.** Le carnet de référence porte
 * cent journées ; cent crans sur la hauteur d'un petit téléphone font six
 * points chacun, et le rail devient une trame grise illisible. Un trait et un
 * curseur se lisent pareil à trois étapes et à cent.
 *
 * La règle qui décide de l'étape en avant est dans `TripDayRail`, côté
 * `:core` : c'est la seule part qui se teste sans écran, et elle est commune
 * aux deux apps.
 */
@Composable
internal fun TripDayRailView(steps: List<TripStep>, activeId: String?, modifier: Modifier = Modifier) {
    // Sous deux étapes, le rail n'apprend rien : il dirait « tu es à la seule
    // étape du voyage ».
    if (steps.size <= 1) return

    val index = activeId?.let { id -> steps.indexOfFirst { it.id == id }.takeIf { it >= 0 } }

    // Où le curseur se pose, de 0 en haut à 1 en bas.
    val cible = if (index == null) 0f else index.toFloat() / (steps.size - 1).toFloat()
    val progress by animateFloatAsState(cible, label = "railProgress")

    // Le curseur grandit quand le voyage est court : à trois étapes, un
    // curseur d'un tiers du trait se lit ; le même à cent étapes serait un
    // point perdu.
    val thumb: Dp = max(18f, LENGTH.value / steps.size).dp

    Row(
        modifier
            .padding(end = MemoBookSpacing.screenMargin)
            // VoiceOver et TalkBack lisent déjà chaque carte d'étape ; le rail
            // ne dirait rien de plus que ce qu'il montre.
            .clearAndSetSemantics {},
        horizontalArrangement = Arrangement.spacedBy(MemoBookSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (index != null) {
            BrandText(
                text = "${steps[index].number}",
                style = MemoBookFont.caption,
                color = MemoBookColor.ink.copy(alpha = 0.55f),
                textAlign = TextAlign.End,
                // Le nombre ne doit pas faire sauter le rail d'un chiffre à
                // deux : la place de trois chiffres est réservée d'avance.
                modifier = Modifier.widthIn(min = 22.dp),
            )
        }

        Box(Modifier.width(WIDTH).height(LENGTH)) {
            Box(
                Modifier
                    .width(WIDTH)
                    .height(LENGTH)
                    .clip(CircleShape)
                    .background(MemoBookColor.ink.copy(alpha = 0.12f)),
            )
            Box(
                Modifier
                    .offset(y = (LENGTH - thumb) * progress)
                    .width(WIDTH)
                    .height(thumb)
                    .clip(CircleShape)
                    .background(MemoBookColor.action),
            )
        }
    }
}

/** La hauteur du trait, assez longue pour que le curseur ait du chemin. */
private val LENGTH = 132.dp
private val WIDTH = 3.dp
