package com.memobook.feature.chat

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.content.FileProvider
import com.memobook.core.ChatContextStep
import com.memobook.core.ChatCopy
import com.memobook.core.ChatDelivery
import com.memobook.core.ChatMessage
import com.memobook.core.ChatMessageBody
import com.memobook.core.PhotoAttachment
import com.memobook.core.TranscriptCard
import com.memobook.design.BrandButton
import com.memobook.design.BrandRow
import com.memobook.design.BrandRowGroup
import com.memobook.design.BrandSheet
import com.memobook.design.MemoBookSpacing
import com.memobook.feature.PhotoFlow
import java.io.File

/**
 * **Le menu d'un appui long sur une bulle** (T270, T321). Jumeau de
 * `ChatMessageMenu.swift`, geste pour geste.
 *
 * ⚠️ **Une feuille par le bas, là où iOS ouvre le menu du système**
 * (choix de Hugo, 30/11/2026). C'est le seul endroit où les deux apps ne se
 * ressemblent pas, et ce n'est pas un oubli : le menu contextuel d'Android
 * est un composant Material (`DropdownMenu`), et le design system interdit
 * Material (`android/CLAUDE.md`). Le redessiner collé à la bulle aurait fait
 * un nouveau composant de marque — placement près des bords, débordement en
 * texte très gros — pour imiter une convention qui n'est pas celle d'ici. Une
 * [BrandSheet] et des [BrandRowGroup], eux, existent déjà, tiennent à toutes
 * les tailles de texte et TalkBack les lit sans rien ajouter.
 *
 * ⚠️ **« Déplacer » est un second temps de la même feuille**, pas une feuille
 * posée dessus : une feuille ne s'empile pas (`ios/CLAUDE.md` § Design
 * system). C'est le sous-menu d'iOS, dans la forme de la maison.
 *
 * ⚠️ **Sans pictogrammes**, comme sur iOS : les icônes d'un menu du système
 * sont des SF Symbols là-bas et des icônes Material ici, et l'app n'en pose
 * aucune — ses pictogrammes viennent de Figma. Des libellés seuls.
 */
@Composable
internal fun ChatMessageMenu(
    gestures: List<ChatMessageGesture>,
    onGesture: (ChatMessageGesture) -> Unit,
) {
    // Le second temps : les étapes où le souvenir peut aller. Dans la même
    // feuille, dont le titre et le contenu changent.
    var destinations: List<ChatContextStep>? by remember { mutableStateOf(null) }
    val steps = destinations

    BrandSheet(if (steps == null) ChatCopy.Menu.title else ChatCopy.Menu.moveTitle) {
        Column(verticalArrangement = Arrangement.spacedBy(MemoBookSpacing.s)) {
            if (steps != null) {
                BrandRowGroup {
                    +steps.map { step ->
                        // Elle agit et referme : pas de chevron.
                        BrandRow(step.label, leadsSomewhere = false, action = { onGesture(ChatMessageGesture.MoveTo(step)) })
                    }
                }
                return@Column
            }

            val rows = gestures.mapNotNull { gesture ->
                when (gesture) {
                    // Le rouge n'est pas un ton de `BrandRow`, et « Supprimer »
                    // ne doit pas se lire comme « Copier » : il sort du groupe
                    // et prend le bouton destructif de la maison, celui des
                    // feuilles « Supprimer ce voyage » et « Supprimer cette
                    // étape ».
                    is ChatMessageGesture.Delete -> null
                    // Elle n'est pas offerte telle quelle : c'est elle qui
                    // ouvre le second temps.
                    // **La seule ligne qui garde son chevron** : elle mène
                    // bien quelque part, au choix de l'étape.
                    is ChatMessageGesture.Move ->
                        BrandRow(ChatCopy.Menu.move, action = { destinations = gesture.steps })
                    is ChatMessageGesture.MoveTo -> null
                    // ⚠️ **Sans chevron** : ces gestes agissent et
                    // referment la feuille. Le chevron promet un écran ou une
                    // feuille, et « Copier » ne mène nulle part.
                    else -> BrandRow(gesture.label, leadsSomewhere = false, action = { onGesture(gesture) })
                }
            }

            if (rows.isNotEmpty()) BrandRowGroup { +rows }

            if (gestures.any { it is ChatMessageGesture.Delete }) {
                BrandButton(
                    ChatCopy.Menu.delete,
                    style = BrandButton.Style.Destructive,
                    fillsWidth = true,
                    action = { onGesture(ChatMessageGesture.Delete) },
                )
            }
        }
    }
}

/**
 * **Un geste du menu d'une bulle.**
 *
 * ⚠️ **Ce type n'existe pas sur iOS, et c'est volontaire.** Là-bas le menu est
 * une vue de boutons, et la règle « quel geste pour quelle bulle » vit dans son
 * `body` — elle ne se teste donc pas sans écran. Ici elle est une liste, rendue
 * par [ChatMessageMenu.gestures] : la feuille la dessine, le rotor TalkBack la
 * lit, et les tests la vérifient. Une seule règle pour les trois.
 */
internal sealed interface ChatMessageGesture {
    /** Ce que la feuille écrit sur la ligne, et ce que TalkBack annonce. */
    val label: String

    /** **Les quatre gestes d'une fiche de MEMO** (T288) : son appui long à elle. */
    data class Reanalyse(val card: TranscriptCard) : ChatMessageGesture {
        override val label = ChatCopy.Menu.reanalyse
    }

    data object EditByHand : ChatMessageGesture {
        override val label = ChatCopy.Menu.editByHand
    }

    data class ChangeDates(val card: TranscriptCard) : ChatMessageGesture {
        override val label = ChatCopy.Menu.changeDates
    }

    data class ChangePlace(val card: TranscriptCard) : ChatMessageGesture {
        override val label = ChatCopy.Menu.changePlace
    }

    data object Copy : ChatMessageGesture {
        override val label = ChatCopy.Menu.copy
    }

    data object Share : ChatMessageGesture {
        override val label = ChatCopy.Menu.share
    }

    /** Le geste qui ouvre le choix de l'étape — le sous-menu d'iOS. */
    data class Move(val steps: List<ChatContextStep>) : ChatMessageGesture {
        override val label = ChatCopy.Menu.move
    }

    /**
     * Une étape d'arrivée. **Plate au rotor TalkBack**, où rien ne s'ouvre en
     * second temps : une action par étape, nommée en entier — « Déplacer dans
     * Étape 2 · Trastevere ».
     */
    data class MoveTo(val step: ChatContextStep) : ChatMessageGesture {
        override val label = ChatCopy.Menu.moveTo(step.label)
    }

    /**
     * **L'étoile verte** : cette photo illustre son étape. Le même geste la
     * décroche, d'où le libellé qui change.
     */
    data class StepCover(val photo: PhotoAttachment) : ChatMessageGesture {
        override val label =
            if (photo.isStepCover) ChatCopy.Menu.unsetStepCover else ChatCopy.Menu.stepCover
    }

    /** **L'étoile lime** : cette photo est la couverture du voyage. */
    data class TripCover(val photo: PhotoAttachment) : ChatMessageGesture {
        override val label =
            if (photo.isTripCover) ChatCopy.Menu.unsetTripCover else ChatCopy.Menu.tripCover
    }

    data object Delete : ChatMessageGesture {
        override val label = ChatCopy.Menu.delete
    }
}

internal object ChatMessageMenu {
    /**
     * **Les gestes qu'offre cette bulle-ci**, dans l'ordre où iOS les pose.
     *
     * Ce qui ne s'applique pas n'y figure pas — un menu de quatre lignes dont
     * deux ne font rien apprend à ne plus être ouvert.
     *
     */
    fun gestures(message: ChatMessage, model: ChatModel): List<ChatMessageGesture> = buildList {
        // **Les gestes d'une fiche, d'abord** (T288) : ce sont les siens, et
        // ils parlent du souvenir qu'elle raconte. Copier et partager suivent,
        // comme sur n'importe quelle bulle.
        transcriptCard(message)?.let { card ->
            add(ChatMessageGesture.Reanalyse(card))
            add(ChatMessageGesture.EditByHand)
            add(ChatMessageGesture.ChangeDates(card))
            add(ChatMessageGesture.ChangePlace(card))
        }
        if (!message.spokenText.isNullOrEmpty()) add(ChatMessageGesture.Copy)
        if (isShareable(message)) add(ChatMessageGesture.Share)
        if (model.canMove(message)) {
            val steps = model.destinations(message)
            if (steps.isNotEmpty()) add(ChatMessageGesture.Move(steps))
        }
        // **Les deux étoiles** (T270), sur une bulle qui ne porte **qu'une**
        // photo : sur une bulle qui en porte quatre, « cette photo » ne veut
        // rien dire. Pour les autres, c'est la photo ouverte en plein écran
        // qui porte le geste — là, il n'y a aucun doute sur laquelle.
        singlePhoto(message)?.let { only ->
            // L'étape seulement si la bulle en a une : une photo qui n'est
            // rangée nulle part n'a pas d'étape à illustrer, et une ligne de
            // menu qui ne fait rien est pire que pas de ligne.
            if (message.stepId != null) add(ChatMessageGesture.StepCover(only))
            add(ChatMessageGesture.TripCover(only))
        }
        if (model.canDelete(message)) add(ChatMessageGesture.Delete)
    }

    /**
     * Les mêmes gestes, **à plat**, pour le rotor d'actions de TalkBack : rien
     * ne s'y touche longuement et aucun second temps ne s'y ouvre, donc
     * « Déplacer » devient une action par étape d'arrivée.
     */
    fun accessibilityGestures(message: ChatMessage, model: ChatModel): List<ChatMessageGesture> =
        gestures(message, model).flatMap { gesture ->
            when (gesture) {
                is ChatMessageGesture.Move -> gesture.steps.map { ChatMessageGesture.MoveTo(it) }
                else -> listOf(gesture)
            }
        }

    /**
     * **La fiche de cette bulle**, quand elle en est une et que son souvenir
     * existe (T288) : c'est lui que les quatre gestes corrigent. Une fiche en
     * cours d'écoute ou de rédaction n'en a pas encore — rien à corriger d'un
     * texte qui n'est pas arrivé.
     */
    fun transcriptCard(message: ChatMessage): TranscriptCard? {
        val card = (message.body as? ChatMessageBody.Transcript)?.card ?: return null
        if (card.entryId == null) return null
        return when (card.phase) {
            TranscriptCard.Phase.Ready, TranscriptCard.Phase.Unwritten, TranscriptCard.Phase.Failed -> card
            else -> null
        }
    }

    /**
     * Ce qui se partage : un texte, ou des photos. Un vocal non — partager un
     * fichier audio sans son souvenir n'a pas de sens, et sa fiche, elle, se
     * partage.
     */
    fun isShareable(message: ChatMessage): Boolean {
        val body = message.body
        if (body is ChatMessageBody.Photos) return body.attachments.any { it.displayUrl != null }
        return !message.spokenText.isNullOrEmpty()
    }

    /**
     * La photo de cette bulle, **s'il n'y en a qu'une** — et si elle est
     * arrivée chez nous : une photo qui attend le réseau n'a pas de souvenir à
     * élire. Les deux étoiles s'y brancheront.
     */
    fun singlePhoto(message: ChatMessage) =
        (message.body as? ChatMessageBody.Photos)
            ?.attachments
            ?.singleOrNull()
            ?.takeIf { message.delivery == ChatDelivery.Sent }
}

/**
 * **Ce qu'une bulle partage** : son texte, ou ses photos à leur taille
 * d'écran. Jumeau de `ChatSharing` (`ChatMessageMenu.swift`).
 */
internal class ChatSharing(val text: String? = null, val photos: List<ByteArray> = emptyList())

/**
 * **La feuille de partage du système, pour une bulle.** Jumeau de
 * `ChatShareSheet` (`ChatMessageMenu.swift`), qui est là-bas un
 * `UIActivityViewController`.
 *
 * Un cousin de `BookShareSheet`, et volontairement plus simple : le carnet
 * partage un lien, un aperçu et deux gestes à lui ; une bulle partage ce
 * qu'elle dit.
 */
internal object ChatShareSheet {
    /**
     * Le dossier du cache que le `FileProvider` prête — voir
     * `res/xml/photo_paths.xml` de `:app`. Les photos d'un partage y sont
     * réécrites à chaque fois : une app qui reçoit l'image la copie, et rien
     * ici n'a à survivre au geste.
     */
    private const val FOLDER = "chat-photos"

    /** L'intention à lancer : le choix d'une app, sur un `ACTION_SEND` préparé. */
    fun chooser(context: Context, sharing: ChatSharing): Intent? {
        val uris = uris(context, sharing.photos)
        val send = when {
            uris.size > 1 -> Intent(Intent.ACTION_SEND_MULTIPLE).apply {
                type = "image/jpeg"
                putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
            }

            uris.size == 1 -> Intent(Intent.ACTION_SEND).apply {
                type = "image/jpeg"
                putExtra(Intent.EXTRA_STREAM, uris.first())
            }

            !sharing.text.isNullOrEmpty() -> Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, sharing.text)
            }

            // Ni texte ni photo : le modèle ne pose pas de partage vide, mais
            // une image qui n'a pas pu s'écrire sur le disque arrive ici. Mieux
            // vaut ne rien ouvrir qu'ouvrir une feuille vide.
            else -> return null
        }

        if (uris.isNotEmpty()) {
            send.clipData = ClipData.newRawUri(null, uris.first())
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            // Le texte d'abord quand il y en a : c'est le corps du message dans
            // une app de messagerie, la photo en pièce jointe à côté.
            if (!sharing.text.isNullOrEmpty()) send.putExtra(Intent.EXTRA_TEXT, sharing.text)
        }

        return Intent.createChooser(send, null)
    }

    private fun uris(context: Context, photos: List<ByteArray>): List<Uri> {
        if (photos.isEmpty()) return emptyList()
        val folder = File(context.cacheDir, FOLDER)
        return photos.mapIndexedNotNull { index, bytes ->
            try {
                folder.mkdirs()
                val file = File(folder, "photo-$index.jpg")
                file.writeBytes(bytes)
                FileProvider.getUriForFile(context, PhotoFlow.authority(context), file)
            } catch (_: Exception) {
                // Un disque plein ne doit pas faire tomber la conversation : on
                // partage ce qui a pu s'écrire.
                null
            }
        }
    }
}
