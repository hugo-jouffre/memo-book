package com.memobook.feature.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.memobook.core.ChatCopy
import com.memobook.core.PhotoAttachment
import com.memobook.design.MemoBookColor
import com.memobook.design.MemoBookShadow
import com.memobook.design.R
import com.memobook.design.brandShadow
import com.memobook.design.scaled

/**
 * **Les deux étoiles d'une photo** (T270, porté par T321). Jumeau de
 * `ChatCoverStars.swift`.
 *
 * La verte dit qu'elle est la photo principale de son **étape**, la lime
 * qu'elle est celle du **voyage**. Une photo peut porter les deux, et elles se
 * posent alors côte à côte.
 *
 * Rien quand la photo n'est ni l'une ni l'autre — le cas de presque toutes :
 * une pastille vide sur chaque vignette ferait une grille de décorations.
 *
 * ⚠️ **Le lime, ici, n'est pas l'abonnement.** La règle de la marque veut que
 * le lime ne dise que l'abonnement (T7) ; T270 le demande nommément pour cette
 * étoile — « étoile lime à contour vert ». C'est la première exception, et
 * elle tient à ce que l'étoile n'est pas un bouton : elle ne propose rien,
 * elle marque.
 */
@Composable
internal fun ChatCoverStars(photo: PhotoAttachment, modifier: Modifier = Modifier) {
    if (!photo.isStepCover && !photo.isTripCover) return

    // L'étoile suit le corps du texte : sur une vignette de 76 dp, elle doit
    // rester lisible sans manger la photo.
    val side = scaled(20.dp)

    Row(
        modifier.clearAndSetSemantics {},
        horizontalArrangement = Arrangement.spacedBy(3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // L'étape : une pastille verte, l'étoile en crème dedans.
        if (photo.isStepCover) {
            Badge(side, disc = MemoBookColor.action, star = MemoBookColor.paper, ring = null)
        }
        // Le voyage : la pastille lime, cerclée de vert, l'étoile à l'encre —
        // « étoile lime à contour vert » (T270).
        if (photo.isTripCover) {
            Badge(side, disc = MemoBookColor.accent, star = MemoBookColor.ink, ring = MemoBookColor.action)
        }
    }
}

/**
 * ⚠️ **Une pastille, et non l'étoile seule.** `icon_star` est une étoile **de
 * contour** : posée telle quelle sur une photo, son trait de 1 dp se perd dans
 * n'importe quel feuillage. La couleur doit donc porter sur un aplat — c'est
 * elle qui dit laquelle des deux étoiles on regarde, et elle doit se lire d'un
 * coup d'œil sur une vignette de 76 dp.
 */
@Composable
private fun Badge(side: Dp, disc: Color, star: Color, ring: Color?) {
    Box(
        Modifier
            .size(side)
            .brandShadow(MemoBookShadow.Soft, CircleShape)
            .background(disc, CircleShape)
            .then(if (ring == null) Modifier else Modifier.border(1.5.dp, ring, CircleShape)),
        contentAlignment = Alignment.Center,
    ) {
        androidx.compose.foundation.Image(
            painter = painterResource(R.drawable.icon_star),
            contentDescription = null,
            colorFilter = ColorFilter.tint(star),
            modifier = Modifier.padding(side * 0.18f),
        )
    }
}

/**
 * Ce que TalkBack dit d'une bulle de photos, en plus de son nombre.
 *
 * Sur la bulle entière et non par photo : la bulle est **un** élément pour le
 * lecteur d'écran, et annoncer quatre étoiles l'une après l'autre dans une
 * grille de quatre vignettes ne se suit pas.
 */
internal fun spokenCoverValue(photos: List<PhotoAttachment>): String {
    val step = photos.any { it.isStepCover }
    val trip = photos.any { it.isTripCover }
    return when {
        step && trip -> ChatCopy.Menu.spokenBothCovers
        step -> ChatCopy.Menu.spokenStepCover
        trip -> ChatCopy.Menu.spokenTripCover
        else -> ""
    }
}
