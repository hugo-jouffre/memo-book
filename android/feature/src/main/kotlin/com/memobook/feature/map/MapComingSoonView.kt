package com.memobook.feature.map

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import com.memobook.core.MapCopy
import com.memobook.design.BrandScreenHeader
import com.memobook.design.BrandText
import com.memobook.design.MemoBookColor
import com.memobook.design.MemoBookFont
import com.memobook.design.MemoBookSpacing
import com.memobook.design.R

/**
 * « La carte sera bientôt disponible » (T343) : ce que l'app montre en
 * attendant la carte du voyage (T33). Jumeau de `MapComingSoonView.swift`.
 *
 * **Rien n'y dépend du voyage ni du réseau.** L'image est la même pour tous —
 * un archipel sans nom, pour ne pas faire croire que c'est le trajet du
 * voyageur —, et l'écran s'ouvre donc aussi hors ligne.
 */
@Composable
fun MapComingSoonView(onBack: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .background(MemoBookColor.background)
            .verticalScroll(rememberScrollState())
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .padding(horizontal = MemoBookSpacing.screenMargin)
            .padding(top = MemoBookSpacing.xs, bottom = MemoBookSpacing.l),
        verticalArrangement = Arrangement.spacedBy(MemoBookSpacing.m),
    ) {
        BrandScreenHeader(MapCopy.title, onBack = onBack)

        Image(
            painterResource(R.drawable.illustration_map_teaser),
            // Elle ne dit rien que le titre ne dise déjà.
            contentDescription = null,
            contentScale = ContentScale.FillWidth,
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(MemoBookSpacing.largeCornerRadius)),
        )

        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MemoBookSpacing.xs),
        ) {
            BrandText(
                MapCopy.soon,
                MemoBookFont.h1,
                Modifier.semantics { heading() },
                color = MemoBookColor.ink,
                textAlign = TextAlign.Center,
            )
            BrandText(MapCopy.soonDetail, MemoBookFont.body, color = MemoBookColor.inkMuted, textAlign = TextAlign.Center)
        }
    }
}

@Preview(locale = "fr-rFR", name = "La carte, bientôt", widthDp = 390, heightDp = 844)
@Composable
private fun MapComingSoonPreview() {
    MapComingSoonView(onBack = {})
}
