package com.memobook.feature.chat

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.LaunchedEffect
import com.memobook.core.ChatCopy
import com.memobook.core.TranscriptCard
import com.memobook.design.BrandButton
import com.memobook.design.BrandDateField
import com.memobook.design.BrandSheet
import com.memobook.design.BrandTextField
import com.memobook.design.MemoBookSpacing
import java.time.LocalDate
import java.time.ZoneId

/**
 * **Le geste de fiche dont la feuille est ouverte** (T288, porté par T321).
 * Jumeau de `ChatFactsEdit` (`ChatFactsSheets.swift`).
 */
sealed interface ChatFactsEdit {
    val card: TranscriptCard

    data class Dates(override val card: TranscriptCard) : ChatFactsEdit

    data class Place(override val card: TranscriptCard) : ChatFactsEdit

    /**
     * L'identité qui présente la feuille : le souvenir **et** le geste — un
     * second geste sur la même fiche remplace la feuille ouverte.
     */
    val id: String
        get() = when (this) {
            is Dates -> "dates-${card.entryId.orEmpty()}"
            is Place -> "place-${card.entryId.orEmpty()}"
        }
}

/**
 * **« Changer les dates »** : un jour, ou une période. Jumeau de
 * `TranscriptDatesSheet`.
 *
 * Deux champs et non un calendrier de plage ([com.memobook.design.BrandRangeCalendar]) :
 * la réponse courante est **une seule journée**, et le second champ ne sert
 * qu'aux récits qui couvrent plusieurs jours. Un calendrier de plage
 * demanderait deux gestes pour le cas le plus fréquent et pousserait la
 * feuille au plafond — c'est la raison même de [BrandDateField].
 */
@Composable
internal fun TranscriptDatesSheet(card: TranscriptCard, onSave: (LocalDate?, LocalDate?) -> Unit) {
    val zone = ZoneId.systemDefault()
    var from by remember(card.entryId) { mutableStateOf(card.livedFrom?.atZone(zone)?.toLocalDate()) }
    var to by remember(card.entryId) { mutableStateOf(card.livedTo?.atZone(zone)?.toLocalDate()) }

    BrandSheet(ChatCopy.Facts.datesTitle, paragraphs = listOf(ChatCopy.Facts.datesLead)) {
        Column(verticalArrangement = Arrangement.spacedBy(MemoBookSpacing.s)) {
            // On ne raconte pas demain : la borne évite la faute de frappe
            // d'un doigt sur le calendrier, comme pour une photo.
            BrandDateField(
                label = ChatCopy.Facts.from,
                date = from,
                onDateChange = { from = it },
                range = LocalDate.MIN..(to ?: LocalDate.now()),
            )

            // La fin n'a de sens qu'avec un départ, et seulement pour une
            // période : elle disparaît tant qu'aucun jour n'est posé.
            if (from != null) {
                BrandDateField(
                    label = ChatCopy.Facts.to,
                    date = to,
                    onDateChange = { to = it },
                    range = (from ?: LocalDate.MIN)..LocalDate.MAX,
                )
            }

            BrandButton(ChatCopy.Facts.save, fillsWidth = true) { onSave(from, to) }

            // Seulement là où une main est passée : ailleurs, le lien ne
            // ferait rien, et un geste sans effet se lit comme une panne.
            if (card.livedDaysByHand) {
                BrandButton(
                    ChatCopy.Facts.revertDates,
                    style = BrandButton.Style.Link,
                    fillsWidth = true,
                ) { onSave(null, null) }
            }
        }
    }
}

/**
 * **« Changer le nom du lieu »** : un champ, et le lieu deviné en exemple.
 * Jumeau de `TranscriptPlaceSheet`.
 */
@Composable
internal fun TranscriptPlaceSheet(card: TranscriptCard, onSave: (String?) -> Unit) {
    var name by remember(card.entryId) { mutableStateOf(card.placeName.orEmpty()) }
    var focus by remember(card.entryId) { mutableStateOf<PlaceField?>(null) }

    BrandSheet(ChatCopy.Facts.placeTitle, paragraphs = listOf(ChatCopy.Facts.placeLead)) {
        Column(verticalArrangement = Arrangement.spacedBy(MemoBookSpacing.s)) {
            BrandTextField(
                ChatCopy.Facts.place,
                value = name,
                onValueChange = { name = it },
                field = PlaceField.Place,
                focus = focus,
                onFocusChange = { focus = it },
                labelPlacement = BrandTextField.LabelPlacement.Above,
                placeholder = ChatCopy.Facts.placePlaceholder,
            )

            BrandButton(ChatCopy.Facts.save, fillsWidth = true) { onSave(name) }

            if (card.placeByHand) {
                BrandButton(
                    ChatCopy.Facts.revertPlace,
                    style = BrandButton.Style.Link,
                    fillsWidth = true,
                ) { onSave(null) }
            }
        }
    }

    // Le clavier s'ouvre tout seul : la feuille n'a qu'un champ, et c'est pour
    // l'écrire qu'on l'a ouverte.
    LaunchedEffect(card.entryId) { focus = PlaceField.Place }
}

/** Le `@FocusState` d'iOS : l'écran tient le focus, pas le champ. */
private enum class PlaceField { Place }
