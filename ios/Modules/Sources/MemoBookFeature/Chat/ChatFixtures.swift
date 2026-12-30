import Foundation
import MemoBookCore
import MemoBookDesign

// Jeu d'essai du chat — **temporaire**, comme celui de l'accueil, du profil et
// de l'accueil d'un voyage.
//
// L'écran est entièrement piloté par ces données : pas un titre, pas une date,
// pas une bulle n'est écrite dans une vue. Le jour où `GET /v1/trips/:id/chat`
// existe, ce fichier disparaît et rien d'autre ne bouge.
//
// Le voyage est **repris de l'accueil**, par `TripDetail.fixture(id:)` : ouvrir
// une étape doit mener à ce qu'elle montrait, et le chat doit s'ouvrir sur la
// même relance que l'écran du voyage. C'est la même règle qui a fait que
// l'accueil d'un voyage ne réinvente pas son voyage.

extension ChatThread {
    /// **Une** conversation par voyage.
    ///
    /// Et non une par étape : un carnet se relit d'un bout à l'autre, et couper
    /// le récit en autant de fils que d'étapes obligerait à changer de fil pour
    /// relire la veille. Ce sont les messages qui portent leur étape — voir
    /// ``ChatMessage/stepId`` —, ce qui permet quand même d'ouvrir le fil **sur**
    /// une journée.
    ///
    /// Le fil arrive avec ce qui a déjà été raconté : une journée par étape
    /// terminée. Sans cet historique, ouvrir une étape depuis sa carte tombait
    /// sur une conversation vide, et « montre-moi où j'en étais » n'avait rien à
    /// montrer.
    public static func fixture(tripId: String) -> ChatThread {
        let detail = TripDetail.fixture(id: tripId)
        let current = detail.steps.last

        var thread = ChatThread(
            id: tripId,
            title: detail.trip.title,
            avatarUrl: detail.trip.coverPhotoUrl,
            destination: detail.trip.destination,
            greeting: greeting(for: detail.trip.destination),
            preview: preview(for: detail.trip),
            context: ChatContext(
                tripId: tripId,
                tripTitle: detail.trip.title,
                travellerFirstName: HomeFeed.fixture.traveller.firstName,
                // Le portrait du voyageur du jeu d'essai, pour ses vocaux.
                travellerInitials: HomeFeed.fixture.traveller.firstName.first.map { String($0).uppercased() },
                placeName: current?.placeName,
                stepNumber: current?.number,
                stepId: current?.id,
                prompt: detail.prompt,
                // **Les étapes du voyage** (T270), pour que « Déplacer dans
                // une autre étape » ait où aller dans le bac à sable : sans
                // elles, le menu d'un appui long n'offrirait pas le geste, et
                // on ne pourrait pas le regarder sans serveur.
                steps: detail.steps.map {
                    ChatContextStep(
                        id: $0.id, number: $0.number, placeName: $0.placeName, fallbackTitle: $0.fallbackTitle)
                }
            )
        )

        thread.messages = history(of: detail)
        thread.suggestions = thread.messages.isEmpty ? [] : afterAcceptTrio
        // Trois minutes de crédit devant soi : assez pour raconter, et la
        // barre ne prévient de rien tant qu'on ne parle pas longtemps.
        thread.dailyCredit = ChatCreditFixture.fresh
        return thread
    }

    /// La même conversation. Le nom reste, employé par les aperçus.
    public static func conversationFixture(tripId: String) -> ChatThread {
        fixture(tripId: tripId)
    }

    /// L'identifiant de la bulle « reviens demain » du jeu d'essai — pour
    /// qu'un aperçu montre son bouton déjà touché.
    public static let exhaustedNoticeFixtureId = "memo-daily-credit-exhausted"

    /// **Le crédit du jour épuisé** (03/10/2026) : la conversation, puis un
    /// vocal qui a fait tomber le crédit à zéro, la bulle « reviens demain » de
    /// MEMO avec son bouton « Raconter sans limite », et un message écrit
    /// ensuite hors ligne que le serveur a refusé — il attend demain, en gris.
    /// Le fil où MEMO relève une journée manquante — la carte
    /// « ✦ Suggestions », son bouton et son « Ignorer » (19/10/2026).
    public static func missingDayFixture(tripId: String) -> ChatThread {
        var thread = fixture(tripId: tripId)
        thread.messages.append(
            ChatMessage(
                id: "memo-missing-day",
                author: .memo,
                body: .text(ChatFixtureCopy.missingDayMessage),
                sentAt: Date.fixture(27, 8, 2026),
                stepId: thread.context.stepId,
                callToAction: ChatFixtureCopy.missingDayCallToAction
            )
        )
        thread.suggestions = []
        return thread
    }

    /// Le micro et le clavier sont pâlis.
    public static func creditExhaustedFixture(tripId: String) -> ChatThread {
        var thread = fixture(tripId: tripId)
        let now = Date.fixture(27, 8, 2026)
        let stepId = thread.context.stepId

        thread.messages.append(
            ChatMessage(
                id: "voice-daily-credit-last",
                author: .traveller,
                body: .voice(VoiceNote(id: "voice-daily-credit-last", duration: 64, levels: BrandWaveform.sampleLevels)),
                sentAt: now,
                stepId: stepId
            )
        )
        thread.messages.append(
            ChatMessage(
                id: exhaustedNoticeFixtureId,
                author: .memo,
                body: .text(DailyCreditCopy.exhaustedMessage),
                sentAt: now,
                stepId: stepId,
                callToAction: .dailyCreditSubscribe
            )
        )
        thread.messages.append(
            ChatMessage(
                id: "text-daily-credit-tomorrow",
                author: .traveller,
                body: .text("Et le soir, un dernier verre sur la terrasse de l’hôtel."),
                sentAt: now,
                stepId: stepId,
                delivery: .waitingForCredit(until: Date.fixture(28, 8, 2026))
            )
        )
        thread.suggestions = []
        thread.dailyCredit = ChatCreditFixture.exhausted
        return thread
    }

    /// **Un vocal plus long qu'une journée de crédit** (03/10/2026) : sept
    /// minutes dites hors ligne, que le serveur refusera même pot plein. La
    /// bulle attend l'illimité — « Trop long pour une journée · Passer en
    /// illimité » — et le crédit du jour, lui, reste entier.
    public static func tooLongForADayFixture(tripId: String) -> ChatThread {
        var thread = fixture(tripId: tripId)
        thread.messages.append(
            ChatMessage(
                id: "voice-too-long-for-a-day",
                author: .traveller,
                body: .voice(VoiceNote(id: "voice-too-long-for-a-day", duration: 420, levels: BrandWaveform.sampleLevels)),
                sentAt: Date.fixture(27, 8, 2026),
                stepId: thread.context.stepId,
                delivery: .waitingForUnlimited
            )
        )
        thread.suggestions = []
        thread.dailyCredit = ChatCreditFixture.fresh
        return thread
    }

    // MARK: - Ce qui a déjà été raconté

    /// Une journée par étape : un vocal, la fiche que MEMO en a tirée, sa
    /// relance, et la validation du voyageur.
    ///
    /// Les dates sont **figées** (`Date.fixture`) : un écran qui change de texte
    /// selon le jour n'est plus comparable à la maquette.
    private static func history(of detail: TripDetail) -> [ChatMessage] {
        guard !detail.steps.isEmpty else { return [] }
        let fallbackDay = Date.fixture(26, 8, 2026)

        var messages: [ChatMessage] = [
            ChatMessage(
                id: "memo-opening",
                author: .memo,
                body: .text(ChatCopy.opening),
                sentAt: detail.steps[0].startDate ?? fallbackDay
            )
        ]

        // La dernière étape est celle qu'on est en train de vivre : elle n'a pas
        // encore été racontée, et c'est justement sur elle que le fil s'ouvre.
        for (index, step) in detail.steps.dropLast().enumerated() {
            let day = step.startDate ?? fallbackDay
            let note = VoiceNote(
                id: "voice-\(step.id)",
                duration: 37 + Double(index) * 11,
                levels: BrandWaveform.sampleLevels
            )

            messages.append(
                ChatMessage(
                    id: "voice-\(step.id)",
                    author: .traveller,
                    body: .voice(note),
                    sentAt: day,
                    stepId: step.id,
                    // **Le souvenir de ce vocal** — le même que celui de sa
                    // fiche. Sans lui, « Supprimer » ne paraît pas dans le
                    // menu de l'appui long (T270) : le geste efface un
                    // souvenir, pas une bulle, et une bulle qui n'en porte
                    // aucun n'a rien à effacer.
                    disposition: .memory,
                    entryId: "\(step.id)-entry",
                    // **La pastille de MEMO** (T296) : sans elle, le bac à
                    // sable ne montrerait ni le déplacement relevé ni le ✅,
                    // et les deux ne se regarderaient qu'avec un serveur. Le
                    // libellé vient du serveur en vrai — ici c'est un jeu
                    // d'essai, donc il est écrit à la main.
                    reaction: index == 0
                        ? ChatReaction(emoji: "🚂", label: "MEMO a noté ton trajet en train")
                        : ChatReaction(emoji: "✅", label: "MEMO l’a pris en compte")
                )
            )
            messages.append(
                ChatMessage(
                    id: "memo-\(step.id)-transcript",
                    author: .memo,
                    body: .transcript(
                        TranscriptCard(
                            title: "Retranscription étape \(step.number)",
                            heading: headings[index % headings.count],
                            capturedAt: day,
                            // Le jeu d'essai situe ses étapes : la fiche y
                            // montre donc une date et un lieu compris (T308).
                            livedFrom: step.startDate,
                            livedTo: step.endDate,
                            placeName: step.placeName,
                            duration: note.duration,
                            text: transcripts[index % transcripts.count],
                            // **Les deux versions dans le bac à sable** : sans
                            // elles, la fiche n'y montre jamais sa bascule
                            // « Mot pour mot » ni « Ré-analyser », et ces
                            // trois boutons ne se vérifient qu'avec un
                            // back-end et un vrai vocal. Le brut est la même
                            // phrase sans ponctuation : c'est ce qu'une
                            // transcription rend.
                            isSimulated: true,
                            // Sans identifiant de souvenir, la fiche ne
                            // dessine ni la bascule ni ses boutons : ils
                            // agissent sur un souvenir précis.
                            entryId: "\(step.id)-entry",
                            footnote: ChatCopy.transcriptFootnote,
                            rawText: transcripts[index % transcripts.count]
                                .replacingOccurrences(of: ",", with: "")
                                .lowercased(),
                            writtenText: transcripts[index % transcripts.count],
                            stepNumber: step.number
                        )
                    ),
                    sentAt: day,
                    stepId: step.id
                )
            )
            // **Deux photos par étape** (T270) : sans bulle de photos dans le
            // jeu d'essai, ni « Déplacer dans une autre étape » ni les deux
            // étoiles ne se regardent sans serveur. Elles n'ont pas
            // d'adresse : la trame de `TripCoverPlaceholder` les dessine,
            // comme pour une photo qui n'est pas encore arrivée.
            messages.append(
                ChatMessage(
                    id: "photos-\(step.id)",
                    author: .traveller,
                    body: .photos([
                        PhotoAttachment(id: "\(step.id)-photo-1", isStepCover: index == 0),
                        PhotoAttachment(id: "\(step.id)-photo-2"),
                    ]),
                    sentAt: day,
                    stepId: step.id,
                    disposition: .memory,
                    entryId: "\(step.id)-photo-1"
                )
            )
            // **Validée d'un 👍 pour la première étape** (T296) : la bulle
            // de MEMO porte la pastille, et aucune bulle « Ça me convient »
            // ne suit — c'est exactement ce que le geste évite d'écrire. Les
            // suivantes gardent la puce, pour que le bac à sable montre les
            // deux chemins.
            let validatedByReaction = index == 0
            // **La dernière étape racontée attend encore** (T296) : sa bulle
            // offre « Ça me convient », donc le 👍 en creux se propose
            // dessous. Sans elle, le bac à sable ne montrerait que des
            // pastilles déjà posées, et le geste lui-même ne s'y
            // regarderait pas.
            let awaitsValidation = index == detail.steps.count - 2
            messages.append(
                ChatMessage(
                    id: "memo-\(step.id)-after",
                    author: .memo,
                    body: .text(ChatCopy.afterTranscript),
                    sentAt: day,
                    stepId: step.id,
                    suggestions: awaitsValidation ? validationTrio : nil,
                    reaction: validatedByReaction ? ChatCopy.Reaction.validated : nil
                )
            )
            if awaitsValidation { continue }
            if !validatedByReaction {
                messages.append(
                    ChatMessage(
                        id: "traveller-\(step.id)-accept",
                        author: .traveller,
                        body: .text(ChatCopy.Suggest.accept),
                        sentAt: day,
                        stepId: step.id
                    )
                )
            }
            messages.append(
                ChatMessage(
                    id: "memo-\(step.id)-acknowledged",
                    author: .memo,
                    body: .text(ChatCopy.acknowledged),
                    sentAt: day,
                    stepId: step.id
                )
            )
        }

        // **Pas** la relance du jour en dernière bulle : « Comment ça se passe
        // à Testaccio ? » vit sur l'accueil du voyage, et sera une
        // notification — jamais une bulle que MEMO pose de lui-même dans le
        // fil (Hugo, 17/09/2026).
        return messages
    }

    /// Ce que MEMO propose après « C'est enregistré » — le dernier mot du jeu
    /// d'essai : raconter la suite, ou plus tard. Le même jeu que le répondeur
    /// local donne après une validation. **Pas** le trio de validation :
    /// celui-là ne suit qu'une fiche qui porte du vrai texte.
    /// **Le trio de validation**, sous une fiche qui porte du vrai texte :
    /// c'est lui qui fait qu'un 👍 se propose sur la bulle (T296).
    private static let validationTrio = [
        ChatSuggestion(id: "accept", label: ChatCopy.Suggest.accept, symbol: ChatCopy.Suggest.acceptSymbol, intent: .send),
        ChatSuggestion(
            id: "edit-hand",
            label: ChatCopy.Suggest.editByHand,
            symbol: ChatCopy.Suggest.editByHandSymbol,
            intent: .sendThenEditTranscript
        ),
        ChatSuggestion(id: "edit-voice", label: ChatCopy.Suggest.editByVoice, symbol: ChatCopy.Suggest.editByVoiceSymbol, intent: .sendThenSpeak),
    ]

    private static let afterAcceptTrio = [
        ChatSuggestion(
            id: "dictate",
            label: ChatCopy.Suggest.dictate,
            symbol: ChatCopy.Suggest.dictateSymbol,
            intent: .sendThenSpeak
        ),
        ChatSuggestion(
            id: "photos",
            label: ChatCopy.Suggest.importPhotos,
            symbol: ChatCopy.Suggest.importPhotosSymbol,
            intent: .importPhotos
        ),
        ChatSuggestion(id: "later", label: ChatCopy.Suggest.later, symbol: ChatCopy.Suggest.laterSymbol, intent: .send),
    ]

    /// L'accueil nomme **la ville du voyage**.
    ///
    /// C'est ce que la maquette écrit — « Nouveau voyage à Rome ! » —, et c'est
    /// désormais une donnée : ``Destination/city``, ajoutée au modèle et à la
    /// base pour ça (D10). Le pays donnerait « à Italie », qui n'est pas du
    /// français. Sans ville — un tour du monde —, la phrase se replie.
    private static func greeting(for destination: Destination?) -> ChatGreeting {
        ChatGreeting(
            title: destination?.city
                .map { ChatCopy.greetingTitle(place: $0, flag: destination?.flag) }
                ?? ChatCopy.greetingTitleWithoutPlace,
            message: ChatCopy.greetingMessage
        )
    }

    /// Les compteurs de la bannière, tirés de l'avancement du carnet que
    /// l'accueil affiche déjà. Un voyage à venir n'a rien à montrer : la
    /// bannière disparaît plutôt que d'annoncer zéro.
    private static func preview(for trip: Trip) -> ChatBookPreview? {
        guard let progress = trip.progress else { return nil }
        return ChatBookPreview(
            memoryCount: progress.memoryCount,
            pageCount: progress.pageCount,
            isOpenable: trip.isPrintable || progress.pageCount > 0,
            // **Les deux âges du petit livre** (T297), d'après ce que le
            // jeu d'essai a : sa photo de couverture s'il en a une, sinon le
            // plat nu et l'étiquette qui décompte. Un jeu d'essai sans photo
            // doit montrer **quelque chose** — sans ça, le livre s'y
            // regarderait toujours à moitié.
            coverUrl: trip.coverPhotoUrl,
            stepsBeforeCover: trip.coverPhotoUrl == nil ? 2 : nil
        )
    }

    /// Les titres de leurs récits, un court et un long : l'en-tête de la fiche
    /// se juge sur les deux (T352).
    private static let headings = [
        "Avant le décollage",
        "Un café debout au comptoir, comme tout le monde",
        "La fête dans la rue",
    ]

    /// Les récits déjà retranscrits, dans le registre oral d'une transcription
    /// brute. Le premier est celui de la maquette, au caractère près.
    private static let transcripts = [
        """
        Ce voyage commence bien avant le décollage. Depuis plusieurs semaines, \
        l’idée de partir à Lisbonne tourne en boucle dans ma tête.
        Une envie simple : changer d’air, couper avec le rythme habituel, et me \
        retrouver ailleurs, dans une ville que je ne connais pas encore vraiment.
        """,
        """
        alors ce matin on est partis tôt pour éviter la chaleur, euh on a marché \
        jusqu’au marché et là on a pris un café debout au comptoir comme tout le \
        monde, c’était le meilleur moment de la journée franchement
        """,
        """
        bon là on vient de rentrer, on a fait le tour du quartier à pied, il y \
        avait une fête dans la rue avec de la musique jusqu’à tard, du coup on a \
        mangé sur le pouce et on a regardé les gens danser
        """,
    ]
}

/// Des crédits du jour pour les aperçus et le bac à sable : frais, presque
/// épuisé, épuisé, illimité (03/10/2026). Un espace de noms et non des
/// constantes sur ``DailyCredit`` : d'autres écrans tiennent les leurs.
public enum ChatCreditFixture {
    /// Trois minutes de crédit devant soi.
    public static let fresh = credit(usedMs: 120_000)

    /// Vingt-quatre secondes : le bandeau paraît dès qu'on parle.
    public static let lastSeconds = credit(usedMs: 276_000)

    /// Plus rien : micro et clavier pâlis.
    public static let exhausted = credit(usedMs: DailyCredit.Catalog.limitMs)

    /// Un abonné : rien ne compte.
    public static let unlimited = DailyCredit(isUnlimited: true, usedMs: 276_000, day: "2026-08-27")

    private static func credit(usedMs: Int) -> DailyCredit {
        DailyCredit(
            usedMs: usedMs,
            day: "2026-08-27",
            resetsAt: Date.fixture(28, 8, 2026)
        )
    }
}

/// Les textes des bulles d'exemple qui portent un bouton.
public enum ChatFixtureCopy {
    /// La carte « ✦ Suggestions » d'une journée manquante (19/10/2026). Le
    /// texte est celui que le serveur compose (`missingDayNotice`,
    /// `services/conversationCopy.ts`), recopié pour l'aperçu.
    public static let missingDayMessage =
        "Entre ton récit du mardi 25 et celui du jeudi 27, il me manque le mercredi 26 août. "
        + "Si tu veux me le raconter, touche « Compléter l’étape manquante » juste en dessous — sinon on le laisse comme ça."

    public static let missingDayCallToAction = ChatCallToAction(
        id: "fill_missing_day",
        kind: .fillMissingDay,
        label: "Compléter l’étape manquante",
        eyebrow: "Suggestions"
    )

    /// La bulle de la maquette `3653:17090`, sous laquelle MEMO propose
    /// « Modifier l’autorisation ».
    public static let limitedPhotosMessage =
        "MemoBook ne voit qu’une partie de tes photos. Autorise l’accès complet pour retrouver automatiquement les photos de chaque étape."

    /// Le bouton du catalogue du serveur (`open_photo_settings`,
    /// `services/callsToAction.ts`), recopié pour l'aperçu.
    public static let limitedPhotosCallToAction = ChatCallToAction(
        id: "open_photo_settings",
        kind: .openPhotoSettings,
        label: "Modifier l’autorisation",
        eyebrow: "Accès aux photos limité"
    )
}
