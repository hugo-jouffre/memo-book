package com.memobook.feature.home

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.memobook.core.HomeConnection
import com.memobook.design.BrandText
import com.memobook.design.MemoBookColor
import com.memobook.design.MemoBookFont
import com.memobook.design.MemoBookSpacing
import com.memobook.design.PlainButtonIndication
import com.memobook.design.R
import kotlin.math.min

/**
 * **L'icône de connexion de l'accueil** (T329) : barrée et grise sans réseau,
 * le nombre de messages en attente sur son coin, verte quand tout est arrivé.
 * Jumeau de `HomeConnectionButton.swift`.
 *
 * Elle est discrète, donc elle s'explique : la toucher ouvre sa phrase sous la
 * salutation, et TalkBack lit cette phrase au lieu d'un nom d'icône — une fois
 * aussi à chaque changement.
 */
@Composable
internal fun HomeConnectionButton(connection: HomeConnection, onTap: () -> Unit) {
    Box(
        Modifier
            .size(MemoBookSpacing.minimumTapTarget)
            .clickable(interactionSource = null, indication = PlainButtonIndication, role = Role.Button, onClick = onTap)
            .semantics {
                contentDescription = connection.spokenMessage
                liveRegion = LiveRegionMode.Polite
            },
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painterResource(if (connection is HomeConnection.Offline) R.drawable.icon_wifi_off else R.drawable.icon_wifi),
            contentDescription = null,
            colorFilter = ColorFilter.tint(
                when (connection) {
                    is HomeConnection.Offline -> MemoBookColor.gray
                    is HomeConnection.CatchingUp -> MemoBookColor.ink
                    HomeConnection.Restored -> MemoBookColor.valid
                },
            ),
            modifier = Modifier.size(MemoBookSpacing.contentIcon),
        )
        connection.badge?.let { ConnectionBadge(it, Modifier.align(Alignment.TopEnd)) }
    }
}

/**
 * Le petit cercle. Il vit sur le coin d'une icône de taille fixe : aux tailles
 * accessibles, il la recouvrirait. La phrase, elle, dit le nombre en grand.
 */
@Composable
private fun ConnectionBadge(count: String, modifier: Modifier) {
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, min(density.fontScale, 1.15f))) {
        Box(
            modifier
                .clearAndSetSemantics {}
                .background(MemoBookColor.ink, CircleShape)
                .defaultMinSize(minWidth = 18.dp, minHeight = 18.dp)
                .padding(horizontal = 5.dp),
            contentAlignment = Alignment.Center,
        ) {
            BrandText(count, MemoBookFont.caption, color = MemoBookColor.onAction)
        }
    }
}
