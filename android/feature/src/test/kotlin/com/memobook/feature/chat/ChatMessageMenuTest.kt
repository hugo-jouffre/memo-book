@file:OptIn(ExperimentalCoroutinesApi::class)

package com.memobook.feature.chat

import android.content.ContextWrapper
import com.memobook.core.ChatAuthor
import com.memobook.core.ChatContext
import com.memobook.core.ChatContextStep
import com.memobook.core.ChatDelivery
import com.memobook.core.ChatDisposition
import com.memobook.core.ChatMessage
import com.memobook.core.ChatMessageBody
import com.memobook.core.ChatThread
import com.memobook.core.ChatThreadUpdate
import com.memobook.core.ChatTurnStatus
import com.memobook.core.Entry
import com.memobook.core.EntryKind
import com.memobook.core.PhotoAttachment
import com.memobook.core.Status
import com.memobook.core.TranscriptCard
import com.memobook.core.VoiceNote
import com.memobook.networking.ApiError
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import java.io.File
import java.net.URI
import java.nio.file.Files
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * **Les gestes de l'appui long sur une bulle** — déplacer et supprimer (T270,
 * porté par T321). Jumeau de `ChatMessageMenuTests.swift`, cas pour cas.
 *
 * ⚠️ **Le menu est une feuille par le bas** (choix de Hugo, 30/11/2026) :
 * Android n'a aucun menu contextuel du système qui tienne la règle « pas de
 * Material » de la maison. Son dessin se juge à l'œil ; ce qui se teste ici
 * est la règle qu'il lit — qui a droit à quel geste, et ce que chaque geste
 * fait.
 */
class ChatMessageMenuTest {
    private val dispatcher = StandardTestDispatcher()
    private lateinit var cacheDirectory: File

    @BeforeTest
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        cacheDirectory = Files.createTempDirectory("chat-menu").toFile()
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
        cacheDirectory.deleteRecursively()
    }

    /** Un transport qui note ce qu'on lui demande, et qui sait refuser. */
    private class Script(var thread: ChatThread) {
        val deleted = mutableListOf<String>()
        val moved = mutableListOf<Pair<String, String>>()
        val electedStepCovers = mutableListOf<Pair<String, String?>>()
        val electedTripCovers = mutableListOf<String?>()
        var failsDeleting: Throwable? = null
        var failsMoving: Throwable? = null
        val livedDays = mutableListOf<Triple<String, LocalDate?, LocalDate?>>()
        val places = mutableListOf<Pair<String, String?>>()
        val reanalysed = mutableListOf<String>()
        var failsElecting: Throwable? = null
        var failsSavingFacts: Throwable? = null

        fun delete(entryId: String) {
            failsDeleting?.let { throw it }
            deleted += entryId
        }

        fun move(messageId: String, stepId: String) {
            failsMoving?.let { throw it }
            moved += messageId to stepId
        }

        fun electStepCover(stepId: String, entryId: String?) {
            failsElecting?.let { throw it }
            electedStepCovers += stepId to entryId
            mark { message, photo ->
                if (message.stepId != stepId) photo else photo.copy(isStepCover = photo.id == entryId)
            }
        }

        fun electTripCover(entryId: String?) {
            failsElecting?.let { throw it }
            electedTripCovers += entryId
            mark { _, photo -> photo.copy(isTripCover = photo.id == entryId) }
        }

        /**
         * ⚠️ **Le double garde l'étoile**, comme le serveur. Sans ça, la
         * relecture qui suit chaque élection rendrait le fil d'origine, la
         * photo perdrait son étoile, et le geste suivant la **reposerait** au
         * lieu de la décrocher.
         */
        fun setLivedDays(entryId: String, from: LocalDate?, to: LocalDate?): Entry {
            failsSavingFacts?.let { throw it }
            livedDays += Triple(entryId, from, to)
            markCard(entryId) {
                it.situated(
                    from = from?.atStartOfDay(ZoneId.systemDefault())?.toInstant(),
                    to = to?.atStartOfDay(ZoneId.systemDefault())?.toInstant(),
                    place = it.placeName,
                    livedDaysByHand = from != null,
                )
            }
            return entry(entryId)
        }

        fun setPlaceName(entryId: String, name: String?): Entry {
            failsSavingFacts?.let { throw it }
            places += entryId to name
            markCard(entryId) {
                it.situated(
                    from = it.livedFrom,
                    to = it.livedTo,
                    place = name,
                    placeByHand = name != null,
                )
            }
            return entry(entryId)
        }

        /**
         * ⚠️ **Le double garde la correction**, comme le serveur. Sans ça, la
         * relecture qui suit chaque enregistrement rendrait la fiche
         * d'origine, et le test ne mesurerait que l'optimisme de l'app.
         */
        private fun markCard(entryId: String, change: (TranscriptCard) -> TranscriptCard) {
            thread = thread.copy(
                messages = thread.messages.map { message ->
                    val body = message.body
                    if (body is ChatMessageBody.Transcript && body.card.entryId == entryId) {
                        message.copy(body = ChatMessageBody.Transcript(change(body.card)))
                    } else {
                        message
                    }
                },
            )
        }

        fun reanalyse(entryId: String): Entry {
            reanalysed += entryId
            return entry(entryId)
        }

        private fun entry(id: String): Entry {
            val now = Instant.now()
            return Entry(
                id = id,
                memoId = "memo",
                kind = EntryKind.Audio,
                status = Status.Ready,
                redactionStatus = Status.Ready,
                capturedAt = now,
                createdAt = now,
            )
        }

        private fun mark(change: (ChatMessage, PhotoAttachment) -> PhotoAttachment) {
            thread = thread.copy(
                messages = thread.messages.map { message ->
                    val body = message.body
                    if (body !is ChatMessageBody.Photos) {
                        message
                    } else {
                        message.copy(body = ChatMessageBody.Photos(body.attachments.map { change(message, it) }))
                    }
                },
            )
        }
    }

    private fun transport(script: Script): ChatTransport = ChatTransport(
        load = { script.thread },
        poll = { ChatThreadUpdate(messages = emptyList(), turn = ChatTurnStatus.Idle, now = Instant.now()) },
        send = { ChatSendOutcome.Queued },
        editTranscript = { _, _ -> throw ApiError.Server(statusCode = 0, code = null, message = "non") },
        media = { ByteArray(0) },
        deleteMemory = { entryId -> script.delete(entryId) },
        moveMessage = { messageId, stepId -> script.move(messageId, stepId) },
        reanalyse = { entryId -> script.reanalyse(entryId) },
        setLivedDays = { entryId, from, to -> script.setLivedDays(entryId, from, to) },
        setPlaceName = { entryId, name -> script.setPlaceName(entryId, name) },
        electStepCover = { stepId, entryId -> script.electStepCover(stepId, entryId) },
        electTripCover = { entryId -> script.electTripCover(entryId) },
    )

    private fun model(script: Script): ChatModel = ChatModel(
        transport(script),
        ChatAudio(ContextWrapper(null), cacheDirectory),
        callToActionMemory = ChatCallToActionMemory.inMemory(),
        io = dispatcher,
    )

    private val steps = listOf(
        ChatContextStep(id = "step-1", number = 1, placeName = "Trastevere"),
        ChatContextStep(id = "step-2", number = 2, placeName = null),
    )

    private fun thread(messages: List<ChatMessage>, steps: List<ChatContextStep>? = null): ChatThread = ChatThread(
        id = "trip",
        title = "Rome 2026",
        context = ChatContext(tripId = "trip", steps = steps ?: this.steps),
        messages = messages,
        now = Instant.now(),
    )

    private fun photos(
        id: String = "bulle-photos",
        ids: List<String> = listOf("photo-1", "photo-2"),
        stepId: String? = "step-1",
        delivery: ChatDelivery = ChatDelivery.Sent,
    ): ChatMessage = ChatMessage(
        id = id,
        author = ChatAuthor.Traveller,
        body = ChatMessageBody.Photos(ids.map { PhotoAttachment(id = it, remoteUrl = URI("https://x/$it/media")) }),
        sentAt = Instant.now(),
        stepId = stepId,
        delivery = delivery,
        seq = 2,
        disposition = ChatDisposition.Memory,
        entryId = ids.firstOrNull(),
    )

    private fun saidText(
        id: String = "bulle-texte",
        entryId: String? = "entry-1",
        disposition: ChatDisposition? = ChatDisposition.Memory,
    ): ChatMessage = ChatMessage(
        id = id,
        author = ChatAuthor.Traveller,
        body = ChatMessageBody.Text("On a marché jusqu'au Janicule."),
        sentAt = Instant.now(),
        stepId = "step-1",
        delivery = ChatDelivery.Sent,
        seq = 1,
        disposition = disposition,
        entryId = entryId,
    )

    /**
     * Le modèle, son fil chargé. ⚠️ Extension de **`TestScope`** et non de
     * `ChatModel` : `advanceUntilIdle()` n'existe que sur l'horloge du test.
     */
    private suspend fun TestScope.ready(script: Script): ChatModel {
        val model = model(script)
        model.load()
        advanceUntilIdle()
        return model
    }

    private val ChatModel.messages: List<ChatMessage> get() = state.value.thread?.messages.orEmpty()

    // region Ce que chaque bulle propose

    @Test
    fun `une bulle de photos porte un souvenir par image`() = runTest(dispatcher) {
        val model = ready(Script(thread(listOf(photos()))))

        val bulle = model.messages.first()

        assertEquals(listOf("photo-1", "photo-2"), model.memories(bulle))
        assertTrue(model.canDelete(bulle))
    }

    @Test
    fun `une bulle de MEMO ne se supprime pas`() = runTest(dispatcher) {
        val reponse = ChatMessage(
            id = "memo-1",
            author = ChatAuthor.Memo,
            body = ChatMessageBody.Text("Quel beau programme !"),
            sentAt = Instant.now(),
            seq = 3,
        )
        val model = ready(Script(thread(listOf(reponse))))

        val bulle = model.messages.first()

        assertEquals(emptyList(), model.memories(bulle), "La réponse de MEMO n'est pas un souvenir.")
        assertFalse(model.canDelete(bulle))
        assertFalse(model.canMove(bulle))
    }

    @Test
    fun `une precision ne se supprime pas`() = runTest(dispatcher) {
        // « En fait c'était mardi » se rattache au souvenir en cours sans en
        // être un : la supprimer n'a pas de sens, et le serveur refuserait.
        val model = ready(Script(thread(listOf(saidText(disposition = ChatDisposition.Context)))))

        assertEquals(emptyList(), model.memories(model.messages[0]))
    }

    @Test
    fun `une bulle sans disposition compte comme un souvenir`() = runTest(dispatcher) {
        // Un serveur d'avant ne servait pas `disposition` : ses bulles du
        // voyageur sont bien des souvenirs, comme ailleurs dans l'app.
        val model = ready(Script(thread(listOf(saidText(disposition = null)))))

        assertEquals(listOf("entry-1"), model.memories(model.messages[0]))
    }

    @Test
    fun `un souvenir se deplace mais pas une precision`() = runTest(dispatcher) {
        val messages = listOf(
            saidText(),
            photos(),
            saidText("bulle-precision", disposition = ChatDisposition.Context),
        )
        val model = ready(Script(thread(messages)))

        assertTrue(model.canMove(model.messages[0]), "Un récit, oui.")
        assertTrue(model.canMove(model.messages[1]), "Des photos, aussi.")
        assertFalse(model.canMove(model.messages[2]), "Une précision, non.")
    }

    @Test
    fun `la fiche ne se deplace pas`() = runTest(dispatcher) {
        // Elle parle du souvenir sans être la bulle qui l'a apporté : elle se
        // supprime, elle ne se déplace pas — le serveur n'accepte que les
        // bulles du voyageur.
        val fiche = ChatMessage(
            id = "fiche-1",
            author = ChatAuthor.Memo,
            body = ChatMessageBody.Transcript(
                TranscriptCard(
                    title = "Retranscription étape 1",
                    capturedAt = Instant.now(),
                    text = "Le Janicule.",
                    entryId = "entry-1",
                    phase = TranscriptCard.Phase.Ready,
                ),
            ),
            sentAt = Instant.now(),
            stepId = "step-1",
            seq = 2,
        )
        val model = ready(Script(thread(listOf(fiche))))

        assertTrue(model.canDelete(model.messages[0]))
        assertFalse(model.canMove(model.messages[0]))
    }

    @Test
    fun `pas de deplacement sans autre etape`() = runTest(dispatcher) {
        // Un voyage d'une seule étape n'offre pas un déplacement qui ne mène
        // qu'à l'étape où l'on est déjà.
        val seule = listOf(ChatContextStep(id = "step-1", number = 1, placeName = "Trastevere"))
        val model = ready(Script(thread(listOf(photos()), steps = seule)))

        assertEquals(emptyList(), model.destinations(model.messages[0]))
        assertFalse(model.canMove(model.messages[0]))
    }

    @Test
    fun `une bulle qui attend ne se supprime pas par le menu`() = runTest(dispatcher) {
        // C'est « Supprimer » de sa mention qui parle à la file, pas le menu.
        val attend = photos(delivery = ChatDelivery.WaitingForUnlimited)
        val model = ready(Script(thread(listOf(attend))))

        assertFalse(model.canDelete(model.messages[0]))
        assertFalse(model.canMove(model.messages[0]))
    }

    // endregion

    // region Déplacer

    @Test
    fun `deplacer change l'etape tout de suite puis appelle le serveur`() = runTest(dispatcher) {
        val script = Script(thread(listOf(photos())))
        val model = ready(script)

        model.move(model.messages[0], "step-2")

        assertEquals("step-2", model.messages[0].stepId, "La bulle est déplacée avant la réponse.")
        advanceUntilIdle()
        assertEquals(listOf("bulle-photos" to "step-2"), script.moved)
    }

    @Test
    fun `un deplacement refuse remet l'etape d'avant`() = runTest(dispatcher) {
        val script = Script(thread(listOf(photos())))
        script.failsMoving = ApiError.Server(statusCode = 400, code = null, message = "Seules des photos se déplacent.")
        val model = ready(script)

        model.move(model.messages[0], "step-2")
        advanceUntilIdle()

        assertEquals("step-1", model.messages[0].stepId)
        assertNotNull(model.state.value.errorMessage, "Un déplacement qui échoue se dit.")
    }

    // endregion

    // region Supprimer

    @Test
    fun `supprimer retire la bulle et efface chaque photo`() = runTest(dispatcher) {
        val script = Script(thread(listOf(saidText(), photos())))
        val model = ready(script)

        model.delete(model.messages[1])

        assertEquals(listOf("bulle-texte"), model.messages.map { it.id }, "La bulle part de l'écran tout de suite.")
        advanceUntilIdle()
        assertEquals(listOf("photo-1", "photo-2"), script.deleted)
    }

    @Test
    fun `une suppression refusee remet la bulle au meme endroit`() = runTest(dispatcher) {
        val script = Script(thread(listOf(saidText(), photos(), saidText("bulle-trois", entryId = "entry-3"))))
        script.failsDeleting = ApiError.Server(statusCode = 500, code = null, message = "Rien n'a été supprimé.")
        val model = ready(script)

        model.delete(model.messages[1])
        assertEquals(2, model.messages.size)

        advanceUntilIdle()
        assertEquals(
            listOf("bulle-texte", "bulle-photos", "bulle-trois"),
            model.messages.map { it.id },
            "À sa place, et non à la fin : trois bulles plus bas, elle se lirait comme un nouveau message.",
        )
        assertNotNull(model.state.value.errorMessage)
    }

    // endregion

    // region Ce que la feuille offre

    @Test
    fun `un recit offre les quatre gestes, dans l'ordre d'iOS`() = runTest(dispatcher) {
        val model = ready(Script(thread(listOf(saidText()))))

        val gestes = ChatMessageMenu.gestures(model.messages[0], model)

        assertEquals(
            listOf("Copier", "Partager", "Déplacer dans une autre étape", "Supprimer"),
            gestes.map { it.label },
        )
    }

    @Test
    fun `des photos se partagent mais ne se copient pas`() = runTest(dispatcher) {
        // Il n'y a pas de texte à mettre dans le presse-papiers, et une ligne
        // de menu qui ne fait rien est pire que pas de ligne.
        val model = ready(Script(thread(listOf(photos()))))

        val gestes = ChatMessageMenu.gestures(model.messages[0], model)

        assertFalse(gestes.contains(ChatMessageGesture.Copy))
        assertTrue(gestes.contains(ChatMessageGesture.Share))
    }

    @Test
    fun `une photo qui attend le reseau ne se partage pas`() = runTest(dispatcher) {
        // Rien à envoyer ailleurs tant qu'elle n'est nulle part : son
        // `displayUrl` est vide.
        val attendue = ChatMessage(
            id = "bulle-attente",
            author = ChatAuthor.Traveller,
            body = ChatMessageBody.Photos(listOf(PhotoAttachment(id = "photo-1"))),
            sentAt = Instant.now(),
            stepId = "step-1",
            delivery = ChatDelivery.Sending,
            seq = 2,
            disposition = ChatDisposition.Memory,
        )
        val model = ready(Script(thread(listOf(attendue))))

        assertFalse(ChatMessageMenu.isShareable(model.messages[0]))
    }

    @Test
    fun `une bulle de MEMO se copie et se partage, elle ne se supprime pas`() = runTest(dispatcher) {
        val reponse = ChatMessage(
            id = "memo-1",
            author = ChatAuthor.Memo,
            body = ChatMessageBody.Text("Quel beau programme !"),
            sentAt = Instant.now(),
            seq = 3,
        )
        val model = ready(Script(thread(listOf(reponse))))

        val gestes = ChatMessageMenu.gestures(model.messages[0], model)

        assertEquals(listOf("Copier", "Partager"), gestes.map { it.label })
    }

    @Test
    fun `le rotor met une action par etape d'arrivee`() = runTest(dispatcher) {
        // Rien ne s'ouvre en second temps au rotor de TalkBack : « Déplacer »
        // s'y défait en une action nommée en entier par étape.
        val model = ready(Script(thread(listOf(saidText()))))

        val rotor = ChatMessageMenu.accessibilityGestures(model.messages[0], model)

        assertEquals(
            listOf("Copier", "Partager", "Déplacer dans Étape 2", "Supprimer"),
            rotor.map { it.label },
            "Une seule destination ici : l'étape où la bulle est déjà n'en est pas une.",
        )
        assertFalse(rotor.any { it is ChatMessageGesture.Move }, "Le second temps n'existe pas au rotor.")
    }

    @Test
    fun `partager un texte rend son texte`() = runTest(dispatcher) {
        val model = ready(Script(thread(listOf(saidText()))))
        var partage: ChatSharing? = null
        model.onShare = { partage = it }

        model.share(model.messages[0])
        advanceUntilIdle()

        assertEquals("On a marché jusqu'au Janicule.", partage?.text)
        assertTrue(partage?.photos.orEmpty().isEmpty())
    }

    @Test
    fun `partager des photos rend leurs octets, pas leur adresse`() = runTest(dispatcher) {
        // On partage une photo pour qu'elle soit regardée ailleurs : c'est
        // l'image qui part, et non un lien que personne d'autre ne peut ouvrir.
        val model = ready(Script(thread(listOf(photos()))))
        var partage: ChatSharing? = null
        model.onShare = { partage = it }

        model.share(model.messages[0])
        advanceUntilIdle()

        assertEquals(2, partage?.photos?.size)
        assertEquals(null, partage?.text)
    }

    @Test
    fun `un vocal ne se partage pas`() = runTest(dispatcher) {
        // Partager un fichier audio sans son souvenir n'a pas de sens ; sa
        // fiche, elle, se partage.
        val vocal = ChatMessage(
            id = "bulle-vocal",
            author = ChatAuthor.Traveller,
            body = ChatMessageBody.Voice(VoiceNote(id = "vocal-1", duration = 4.0)),
            sentAt = Instant.now(),
            stepId = "step-1",
            delivery = ChatDelivery.Sent,
            seq = 1,
            disposition = ChatDisposition.Memory,
            entryId = "entry-1",
        )
        val model = ready(Script(thread(listOf(vocal))))

        val gestes = ChatMessageMenu.gestures(model.messages[0], model)

        assertFalse(gestes.contains(ChatMessageGesture.Share))
        assertFalse(gestes.contains(ChatMessageGesture.Copy))
    }

    // endregion

    // region Les deux étoiles

    private fun ChatMessage.photos(): List<PhotoAttachment> =
        (body as? ChatMessageBody.Photos)?.attachments.orEmpty()

    @Test
    fun `l'etoile de l'etape se pose avant la reponse`() = runTest(dispatcher) {
        val script = Script(thread(listOf(photos())))
        val model = ready(script)

        model.electStepCover(model.messages[0].photos()[0], model.messages[0])

        assertTrue(model.messages[0].photos()[0].isStepCover, "Posée tout de suite.")
        advanceUntilIdle()
        assertEquals(listOf<Pair<String, String?>>("step-1" to "photo-1"), script.electedStepCovers)
    }

    @Test
    fun `une seule etoile par etape`() = runTest(dispatcher) {
        // Élire la seconde photo enlève l'étoile de la première, et dans le
        // même mouvement.
        val model = ready(Script(thread(listOf(photos()))))
        model.electStepCover(model.messages[0].photos()[0], model.messages[0])

        model.electStepCover(model.messages[0].photos()[1], model.messages[0])

        assertEquals(listOf(false, true), model.messages[0].photos().map { it.isStepCover })
    }

    @Test
    fun `l'etoile se defait par le meme geste`() = runTest(dispatcher) {
        // C'est `null` qui part : le serveur décroche l'étoile.
        val script = Script(thread(listOf(photos())))
        val model = ready(script)
        model.electTripCover(model.messages[0].photos()[0])
        advanceUntilIdle()

        model.electTripCover(model.messages[0].photos()[0])
        advanceUntilIdle()

        assertFalse(model.messages[0].photos()[0].isTripCover)
        assertEquals(listOf("photo-1", null), script.electedTripCovers)
    }

    @Test
    fun `une seule etoile de voyage dans tout le fil`() = runTest(dispatcher) {
        // L'étoile du voyage ne connaît pas les étapes : une seule dans tout
        // le fil, d'une bulle à l'autre.
        val ailleurs = photos(id = "autre-bulle", ids = listOf("photo-3"), stepId = "step-2")
        val model = ready(Script(thread(listOf(photos(), ailleurs))))
        model.electTripCover(model.messages[0].photos()[0])

        model.electTripCover(model.messages[1].photos()[0])

        assertEquals(listOf(false, false), model.messages[0].photos().map { it.isTripCover })
        assertEquals(listOf(true), model.messages[1].photos().map { it.isTripCover })
    }

    @Test
    fun `une election refusee enleve l'etoile`() = runTest(dispatcher) {
        val script = Script(thread(listOf(photos())))
        script.failsElecting = ApiError.Server(statusCode = 500, code = null, message = "Rien n'a été enregistré.")
        val model = ready(script)

        model.electTripCover(model.messages[0].photos()[0])
        assertTrue(model.messages[0].photos()[0].isTripCover, "Posée d'abord.")

        advanceUntilIdle()
        assertFalse(model.messages[0].photos()[0].isTripCover, "Puis reprise.")
        assertNotNull(model.state.value.errorMessage)
    }

    @Test
    fun `les deux etoiles ne paraissent que sur une bulle d'une seule photo`() = runTest(dispatcher) {
        // Sur une bulle qui en porte deux, « cette photo » ne veut rien dire :
        // c'est le plein écran qui porte le geste.
        val seule = photos(id = "bulle-une", ids = listOf("photo-9"))
        val model = ready(Script(thread(listOf(photos(), seule))))

        val deux = ChatMessageMenu.gestures(model.messages[0], model).map { it.label }
        val une = ChatMessageMenu.gestures(model.messages[1], model).map { it.label }

        assertFalse(deux.any { it.startsWith("Photo principale") })
        assertEquals(
            listOf("Photo principale de l’étape", "Photo principale du voyage"),
            une.filter { it.startsWith("Photo principale") },
        )
    }

    @Test
    fun `une photo rangee nulle part n'a pas d'etape a illustrer`() = runTest(dispatcher) {
        val orpheline = photos(id = "bulle-orpheline", ids = listOf("photo-9"), stepId = null)
        val model = ready(Script(thread(listOf(orpheline))))

        val gestes = ChatMessageMenu.gestures(model.messages[0], model).map { it.label }

        assertFalse(gestes.contains("Photo principale de l’étape"))
        assertTrue(gestes.contains("Photo principale du voyage"))
    }

    @Test
    fun `une photo deja elue propose de la decrocher`() = runTest(dispatcher) {
        val seule = photos(id = "bulle-une", ids = listOf("photo-9"))
        val model = ready(Script(thread(listOf(seule))))
        model.electTripCover(model.messages[0].photos()[0])

        val gestes = ChatMessageMenu.gestures(model.messages[0], model).map { it.label }

        assertTrue(gestes.contains("Ne plus être la photo du voyage"))
        assertFalse(gestes.contains("Photo principale du voyage"))
    }

    // endregion

    // region Les quatre gestes d'une fiche

    private fun fiche(
        entryId: String? = "entry-1",
        phase: TranscriptCard.Phase = TranscriptCard.Phase.Ready,
        livedFrom: Instant? = null,
        placeName: String? = null,
        livedDaysByHand: Boolean = false,
        placeByHand: Boolean = false,
    ): ChatMessage = ChatMessage(
        id = "fiche-1",
        author = ChatAuthor.Memo,
        body = ChatMessageBody.Transcript(
            TranscriptCard(
                title = "Retranscription étape 1",
                capturedAt = Instant.now(),
                text = "Le Janicule.",
                entryId = entryId,
                phase = phase,
                livedFrom = livedFrom,
                placeName = placeName,
                livedDaysByHand = livedDaysByHand,
                placeByHand = placeByHand,
            ),
        ),
        sentAt = Instant.now(),
        stepId = "step-1",
        seq = 2,
    )

    private fun ChatMessage.card(): TranscriptCard = (body as ChatMessageBody.Transcript).card

    @Test
    fun `les gestes de la fiche passent devant`() = runTest(dispatcher) {
        val model = ready(Script(thread(listOf(fiche()))))

        val gestes = ChatMessageMenu.gestures(model.messages[0], model).map { it.label }

        assertEquals(
            listOf("Ré-analyser", "Modifier à la main", "Changer les dates", "Changer le nom du lieu"),
            gestes.take(4),
        )
    }

    @Test
    fun `une fiche qui ecoute encore n'a rien a corriger`() = runTest(dispatcher) {
        // Rien à corriger d'un texte qui n'est pas arrivé.
        val model = ready(Script(thread(listOf(fiche(phase = TranscriptCard.Phase.Listening)))))

        val gestes = ChatMessageMenu.gestures(model.messages[0], model).map { it.label }

        assertFalse(gestes.contains("Changer les dates"))
    }

    @Test
    fun `une fiche sans souvenir n'a rien a corriger`() = runTest(dispatcher) {
        val model = ready(Script(thread(listOf(fiche(entryId = null)))))

        assertEquals(null, ChatMessageMenu.transcriptCard(model.messages[0]))
    }

    @Test
    fun `les jours poses partent, et la fiche les montre avant la reponse`() = runTest(dispatcher) {
        val script = Script(thread(listOf(fiche())))
        val model = ready(script)
        val jour = LocalDate.of(2026, 7, 14)

        model.saveLivedDays(jour, null, model.messages[0].card())

        assertTrue(model.messages[0].card().livedDaysByHand, "Posés tout de suite.")
        advanceUntilIdle()
        assertEquals(listOf(Triple<String, LocalDate?, LocalDate?>("entry-1", jour, null)), script.livedDays)
    }

    @Test
    fun `revenir aux dates deduites envoie null`() = runTest(dispatcher) {
        val script = Script(thread(listOf(fiche(livedFrom = Instant.now(), livedDaysByHand = true))))
        val model = ready(script)

        model.saveLivedDays(null, null, model.messages[0].card())
        advanceUntilIdle()

        assertEquals(listOf(Triple<String, LocalDate?, LocalDate?>("entry-1", null, null)), script.livedDays)
        assertFalse(model.messages[0].card().livedDaysByHand, "La rédaction reprend la parole.")
    }

    @Test
    fun `un lieu vide rend la parole a la redaction`() = runTest(dispatcher) {
        // Des espaces ne sont pas un nom de lieu.
        val script = Script(thread(listOf(fiche(placeName = "Trastevere", placeByHand = true))))
        val model = ready(script)

        model.savePlaceName("   ", model.messages[0].card())
        advanceUntilIdle()

        assertEquals(listOf<Pair<String, String?>>("entry-1" to null), script.places)
    }

    @Test
    fun `un lieu corrige part sans ses espaces`() = runTest(dispatcher) {
        val script = Script(thread(listOf(fiche())))
        val model = ready(script)

        model.savePlaceName("  Apollonas ", model.messages[0].card())
        advanceUntilIdle()

        assertEquals(listOf<Pair<String, String?>>("entry-1" to "Apollonas"), script.places)
        assertTrue(model.messages[0].card().placeByHand)
    }

    @Test
    fun `une correction refusee remet la fiche d'avant`() = runTest(dispatcher) {
        val script = Script(thread(listOf(fiche(placeName = "Trastevere"))))
        script.failsSavingFacts = ApiError.Server(statusCode = 500, code = null, message = "Rien n'a été enregistré.")
        val model = ready(script)

        model.savePlaceName("Apollonas", model.messages[0].card())
        assertEquals("Apollonas", model.messages[0].card().placeName, "Posé d'abord.")

        advanceUntilIdle()
        assertEquals("Trastevere", model.messages[0].card().placeName, "Puis repris.")
        assertNotNull(model.state.value.errorMessage)
    }

    @Test
    fun `re-analyser appelle le serveur sur le souvenir de la fiche`() = runTest(dispatcher) {
        val script = Script(thread(listOf(fiche())))
        val model = ready(script)

        model.reanalyse(model.messages[0].card())
        advanceUntilIdle()

        assertEquals(listOf("entry-1"), script.reanalysed)
    }

    @Test
    fun `changer les dates ouvre la feuille sur cette fiche`() = runTest(dispatcher) {
        val model = ready(Script(thread(listOf(fiche()))))

        model.changeDates(model.messages[0].card())

        assertEquals("dates-entry-1", model.state.value.editedFacts?.id)
        model.dismissFactsEdit()
        assertEquals(null, model.state.value.editedFacts)
    }

    // endregion
}
