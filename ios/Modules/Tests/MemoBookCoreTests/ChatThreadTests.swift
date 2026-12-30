import XCTest

@testable import MemoBookCore

/// Ce que le fil sait de lui-même : à quelle étape appartient un message, et ce
/// qu'il faut retrouver quand on l'ouvre depuis une carte d'étape.
final class ChatThreadTests: XCTestCase {
    private let context = ChatContext(tripId: "trip-rome", stepId: "step-3")

    // MARK: - Retrouver une étape

    /// Ouvrir une étape ne rouvre pas son début : on veut **où on en était**.
    func testFindsTheLastMessageOfAStep() throws {
        let thread = makeThread(
            ("a", "step-1"),
            ("b", "step-1"),
            ("c", "step-2"),
            ("d", "step-1"),
            ("e", "step-2")
        )

        XCTAssertEqual(thread.lastMessage(about: "step-1")?.id, "d")
        XCTAssertEqual(thread.lastMessage(about: "step-2")?.id, "e")
    }

    /// Une étape dont rien n'a été dit n'a rien à montrer : l'écran s'ouvre
    /// alors sur la fin du fil, comme d'habitude.
    func testAnUntouchedStepHasNothingToShow() {
        let thread = makeThread(("a", "step-1"))
        XCTAssertNil(thread.lastMessage(about: "step-9"))
    }

    /// Les bulles qui ne parlent d'aucune étape — l'ouverture de MEMO, une
    /// question sur l'abonnement — ne se font pas rattacher par erreur.
    func testMessagesWithoutAStepAreNeverMatched() {
        let thread = makeThread(("opening", nil), ("a", "step-1"))
        XCTAssertEqual(thread.lastMessage(about: "step-1")?.id, "a")
    }

    /// La carte d'une étape ouvre **son récit** — la bulle du voyageur qui
    /// l'a racontée, pas MEMO, pas les photos, pas une précision (Hugo,
    /// 12/10/2026).
    func testFindsTheStoryOfAStep() {
        let date = Date(timeIntervalSince1970: 0)
        let messages = [
            ChatMessage(id: "photos", author: .traveller, body: .photos([]), sentAt: date, stepId: "step-2"),
            ChatMessage(id: "memo", author: .memo, body: .text("Il te convient ?"), sentAt: date, stepId: "step-2"),
            ChatMessage(
                id: "precision", author: .traveller, body: .text("Avec Clara."), sentAt: date, stepId: "step-2",
                disposition: .context
            ),
            ChatMessage(
                id: "story", author: .traveller,
                body: .voice(VoiceNote(id: "story", duration: 30, levels: [])),
                sentAt: date, stepId: "step-2", disposition: .memory
            ),
        ]
        let thread = ChatThread(id: "t", title: "Rome", context: context, messages: messages)

        XCTAssertEqual(thread.storyMessage(about: "step-2")?.id, "story")
        XCTAssertNil(thread.storyMessage(about: "step-9"))
    }

    // MARK: - La ville du voyage

    /// La ville est une donnée à part entière, distincte du pays : c'est elle
    /// qui permet d'écrire « Nouveau voyage à Rome ! ».
    func testGreetingNamesTheCityNotTheCountry() {
        let rome = Destination(name: "Italie", countryCode: "IT", city: "Rome")

        XCTAssertEqual(
            ChatCopy.greetingTitle(place: try! XCTUnwrap(rome.city), flag: rome.flag),
            "Nouveau voyage à Rome ! 🇮🇹"
        )
    }

    /// Un voyage sans ville — un tour du monde — n'a pas de phrase bancale à
    /// afficher : elle se replie.
    func testATripWithoutACityFallsBack() {
        XCTAssertNil(Destination(name: "Italie", countryCode: "IT").city)
        XCTAssertEqual(ChatCopy.greetingTitleWithoutPlace, "Nouveau carnet de voyage !")
    }

    /// Le champ est optionnel côté serveur : une réponse qui ne le porte pas ne
    /// doit pas faire échouer le décodage de tout l'écran.
    func testDecodesADestinationWithoutACity() throws {
        let json = Data(#"{"name":"Italie","countryCode":"IT"}"#.utf8)
        let destination = try JSONDecoder.memoBook.decode(Destination.self, from: json)

        XCTAssertEqual(destination.name, "Italie")
        XCTAssertNil(destination.city)
    }

    // MARK: - Les photos

    /// MEMO recompte ce qu'il a reçu et demande ce qu'on y voit. Il ne décrit
    /// **pas** les images : il ne les a pas regardées.
    func testPhotosAreCountedNeverDescribed() async throws {
        let responder = LocalMemoResponder(voice: .unavailable)
        let attachments = (0..<3).map { PhotoAttachment(id: "p\($0)") }
        let turn = ChatTurn(
            message: ChatMessage(
                id: "t1",
                author: .traveller,
                body: .photos(attachments),
                sentAt: .distantPast
            ),
            history: [],
            context: context
        )

        let reply = try await responder.reply(to: turn)
        let text = try XCTUnwrap(reply.beats.compactMap(textOf).first)

        XCTAssertTrue(text.hasPrefix("3 photos"), text)
        XCTAssertTrue(text.hasSuffix("?"), "MEMO doit demander ce qu'on y voit")
        XCTAssertGreaterThan(reply.beats[0].pauseMilliseconds, 0)
    }

    func testASinglePhotoIsCountedInTheSingular() {
        XCTAssertTrue(ChatCopy.photosReceived(count: 1).hasPrefix("Une photo"))
    }

    /// Le corps d'un message de photos n'a pas de texte : rien à copier, rien à
    /// faire lire à voix haute.
    func testAPhotoMessageHasNothingToSpeak() {
        let message = ChatMessage(
            id: "p",
            author: .traveller,
            body: .photos([PhotoAttachment(id: "p0")]),
            sentAt: .distantPast
        )
        XCTAssertNil(message.spokenText)
    }

    /// Un chemin local ne part **jamais** vers le serveur : il n'a aucun sens
    /// là-bas.
    func testAPhotoNeverEncodesItsLocalPath() throws {
        let attachment = PhotoAttachment(
            id: "p0",
            localUrl: URL(filePath: "/tmp/p0.jpg")
        )
        let json = try JSONEncoder.memoBook.encode(attachment)
        let text = try XCTUnwrap(String(data: json, encoding: .utf8))

        XCTAssertFalse(text.contains("localUrl"), text)
        XCTAssertFalse(text.contains("/tmp/"), text)
    }

    /// Le reçu du serveur rend les photos sous l'identifiant de leur souvenir,
    /// pas sous celui de la bulle posée avant l'envoi : elles gardent quand
    /// même leur fichier local, retrouvé par son rang (30/09/2026).
    func testPhotosKeepTheirLocalFilesWhenTheServerRenamesThem() {
        let sent = ChatMessage(
            id: "tour",
            author: .traveller,
            body: .photos([
                PhotoAttachment(id: "tour-0", localUrl: URL(filePath: "/tmp/tour-0.jpg")),
                PhotoAttachment(id: "tour-1", localUrl: URL(filePath: "/tmp/tour-1.jpg")),
            ]),
            sentAt: .distantPast,
            delivery: .sending
        )
        let received = ChatMessage(
            id: "tour",
            author: .traveller,
            body: .photos([
                PhotoAttachment(id: "souvenir-a", remoteUrl: URL(string: "https://api.test/v1/entries/souvenir-a/media")),
                PhotoAttachment(id: "souvenir-b", remoteUrl: URL(string: "https://api.test/v1/entries/souvenir-b/media")),
            ]),
            sentAt: .distantPast
        )

        guard case .photos(let merged) = received.keepingLocalFiles(of: sent).body else {
            return XCTFail("des photos")
        }
        XCTAssertEqual(merged.map(\.localUrl?.lastPathComponent), ["tour-0.jpg", "tour-1.jpg"])
        XCTAssertEqual(merged.map(\.id), ["souvenir-a", "souvenir-b"], "L'identifiant du serveur fait foi.")
    }

    /// Des listes de longueurs différentes ne se rapprochent pas au rang : ce
    /// ne sont plus les mêmes photos.
    func testPhotosAreNotMatchedByRankWhenTheCountsDiffer() {
        let sent = ChatMessage(
            id: "tour",
            author: .traveller,
            body: .photos([PhotoAttachment(id: "tour-0", localUrl: URL(filePath: "/tmp/tour-0.jpg"))]),
            sentAt: .distantPast
        )
        let received = ChatMessage(
            id: "tour",
            author: .traveller,
            body: .photos([PhotoAttachment(id: "a"), PhotoAttachment(id: "b")]),
            sentAt: .distantPast
        )

        guard case .photos(let merged) = received.keepingLocalFiles(of: sent).body else {
            return XCTFail("des photos")
        }
        XCTAssertTrue(merged.allSatisfy { $0.localUrl == nil })
    }

    // MARK: - Outils

    private func makeThread(_ entries: (id: String, stepId: String?)...) -> ChatThread {
        ChatThread(
            id: "trip-rome",
            title: "Rome entre frère et sœur",
            context: context,
            messages: entries.map { entry in
                ChatMessage(
                    id: entry.id,
                    author: .traveller,
                    body: .text(entry.id),
                    sentAt: .distantPast,
                    stepId: entry.stepId
                )
            }
        )
    }

    private func textOf(_ beat: MemoBeat) -> String? {
        if case .text(let value) = beat.message.body { return value }
        return nil
    }
}

// MARK: - Ce que le serveur rend

/// Le fil tel que `GET /v1/trips/:id/chat` le sert — `backend/src/routes/chatSerializers.ts`
/// —, et le même sans les champs que le jeu d'essai ne porte pas.
final class ChatThreadDecodingTests: XCTestCase {
    private let served = Data(
        """
        {
          "id": "trip-rome", "title": "Rome 2026", "avatarUrl": null,
          "destination": { "name": "Italie", "countryCode": "IT", "city": "Rome" },
          "greeting": { "title": "Nouveau voyage à Rome ! 🇮🇹", "message": "Je suis là." },
          "preview": { "memoryCount": 4, "pageCount": 8, "isOpenable": false },
          "context": { "tripId": "trip-rome", "tripTitle": "Rome 2026", "travellerFirstName": "Hugo",
                       "placeName": "Trastevere", "stepNumber": 3, "stepId": "step-3",
                       "prompt": "Comment ça se passe à Trastevere ?", "memberCount": 2 },
          "messages": [
            { "id": "m1", "seq": 1, "author": "memo", "authorName": null,
              "body": { "kind": "text", "text": "Bonjour" },
              "sentAt": "2026-09-21T08:00:00.000Z", "stepId": null, "disposition": null, "pauseMilliseconds": 700 },
            { "id": "m2", "seq": 2, "author": "traveller", "authorName": "Clara",
              "body": { "kind": "voice", "voice": { "id": "m2", "duration": 37, "levels": [0.2, 0.8], "remoteUrl": "http://localhost:3000/v1/entries/e1/media" } },
              "sentAt": "2026-09-21T18:02:11.000Z", "stepId": "step-3", "disposition": "memory", "pauseMilliseconds": null },
            { "id": "m3", "seq": 3, "author": "memo", "authorName": null,
              "body": { "kind": "transcript", "transcript": { "title": "Retranscription du contexte",
                        "capturedAt": "2026-09-21T18:02:11.000Z", "livedFrom": "2026-09-20T00:00:00.000Z",
                        "livedTo": null, "placeName": "Trastevere", "duration": 37,
                        "text": "Ce matin…", "isSimulated": false, "entryId": "e1", "footnote": null,
                        "phase": "writing", "isValidated": false } },
              "sentAt": "2026-09-21T18:02:12.000Z", "stepId": "step-3", "disposition": null, "pauseMilliseconds": 2800 }
          ],
          "suggestions": [ { "id": "accept", "label": "Ça me convient", "symbol": "👌", "intent": "send" } ],
          "turn": { "status": "replying", "messageId": "m2" },
          "canClear": false,
          "now": "2026-09-21T18:03:00.412Z"
        }
        """.utf8)

    func testDecodesEverythingTheServerAdds() throws {
        let thread = try JSONDecoder.memoBook.decode(ChatThread.self, from: served)

        XCTAssertEqual(thread.context.memberCount, 2)
        XCTAssertEqual(thread.turn, .replying(messageId: "m2"))
        XCTAssertFalse(thread.canClear)
        XCTAssertNotNil(thread.now)
        XCTAssertEqual(thread.messages.map(\.seq), [1, 2, 3])
        XCTAssertEqual(thread.messages[1].authorName, "Clara")
        XCTAssertEqual(thread.messages[1].disposition, .memory)
        XCTAssertEqual(thread.messages[2].pauseMilliseconds, 2800)

        guard case .transcript(let card) = thread.messages[2].body else { return XCTFail("une fiche") }
        XCTAssertEqual(card.phase, .writing)
        XCTAssertEqual(card.entryId, "e1")
        XCTAssertTrue(card.isSettling)
        XCTAssertFalse(card.isValidated)

        guard case .voice(let note) = thread.messages[1].body else { return XCTFail("un vocal") }
        XCTAssertEqual(note.remoteUrl?.lastPathComponent, "media")
        XCTAssertNil(note.localUrl, "Un chemin d'appareil ne vient jamais du serveur.")
    }

    /// T335 : « Je rédige… » seul, la première fois et pas indéfiniment.
    func testAFirstDraftHidesItsTextOnlyForAWhile() {
        let posted = Date(timeIntervalSince1970: 1_800_000_000)
        func card(_ phase: TranscriptCard.Phase, validated: Bool = false, written: String? = nil) -> TranscriptCard {
            TranscriptCard(
                title: "Retranscription", capturedAt: posted, text: "brut", entryId: "e1", phase: phase,
                isValidated: validated, rawText: written == nil ? nil : "brut", writtenText: written
            )
        }
        let soon = posted.addingTimeInterval(20)

        XCTAssertTrue(card(.writing).isFirstDraft(postedAt: posted, now: soon))
        XCTAssertFalse(card(.ready).isFirstDraft(postedAt: posted, now: soon))
        // Une fiche qu'on réécrit garde ce qu'elle montrait.
        XCTAssertFalse(card(.writing, validated: true).isFirstDraft(postedAt: posted, now: soon))
        XCTAssertFalse(card(.writing, written: "rédigé").isFirstDraft(postedAt: posted, now: soon))
        // Une rédaction restée en plan rend le texte.
        XCTAssertTrue(card(.writing).isFirstDraft(postedAt: posted, now: posted.addingTimeInterval(119)))
        XCTAssertFalse(card(.writing).isFirstDraft(postedAt: posted, now: posted.addingTimeInterval(120)))
    }

    /// Le jeu d'essai des aperçus ne porte aucun des champs ajoutés : il décode
    /// encore, avec les valeurs qui ne changent rien.
    func testDecodesAThreadWithoutTheServerFields() throws {
        let bare = Data(
            """
            {
              "id": "t", "title": "T",
              "context": { "tripId": "t" },
              "messages": [
                { "id": "m", "author": "memo", "body": { "kind": "transcript", "transcript": {
                    "title": "Retranscription du contexte", "capturedAt": "2026-09-21T08:00:00.000Z",
                    "text": "…", "isSimulated": true } }, "sentAt": "2026-09-21T08:00:00.000Z" }
              ],
              "suggestions": []
            }
            """.utf8)
        let thread = try JSONDecoder.memoBook.decode(ChatThread.self, from: bare)

        XCTAssertEqual(thread.context.memberCount, 1)
        XCTAssertEqual(thread.turn, .idle)
        XCTAssertTrue(thread.canClear)
        XCTAssertNil(thread.now)
        XCTAssertNil(thread.messages[0].seq)
        guard case .transcript(let card) = thread.messages[0].body else { return XCTFail("une fiche") }
        XCTAssertEqual(card.phase, .ready)
        XCTAssertFalse(card.isSettling)
    }

    /// La fiche porte le titre du récit, et « Voir ma page » ouvre l'aperçu
    /// sans rien envoyer (Hugo, 01/10/2026).
    func testDecodesTheStoryHeadingAndThePreviewIntent() throws {
        let json = Data(
            """
            { "title": "Retranscription étape 2", "stepNumber": 2, "heading": "Dernier brunch à Paros",
              "capturedAt": "2026-09-21T08:00:00.000Z", "text": "…", "phase": "ready" }
            """.utf8)
        let card = try JSONDecoder.memoBook.decode(TranscriptCard.self, from: json)
        XCTAssertEqual(card.title, "Retranscription étape 2")
        XCTAssertEqual(card.stepNumber, 2)
        // Le numéro suit la fiche : corrigée à la main, puis gardée hors ligne.
        XCTAssertEqual(card.situated(from: nil, to: nil, place: nil).stepNumber, 2)
        let kept = try JSONDecoder.memoBook.decode(TranscriptCard.self, from: JSONEncoder.memoBook.encode(card))
        XCTAssertEqual(kept.stepNumber, 2)
        XCTAssertEqual(card.heading, "Dernier brunch à Paros")
        XCTAssertEqual(card.filled(with: "…", isSimulated: false).heading, "Dernier brunch à Paros")

        let intent = try JSONDecoder.memoBook.decode(ChatSuggestion.Intent.self, from: Data("\"open_preview\"".utf8))
        XCTAssertEqual(intent, .openPreview)
    }

    /// Une étape sans lieu se nomme par le titre de son récit, comme sur
    /// l'accueil du voyage — et par son seul numéro d'un serveur plus ancien (T350).
    func testAStepWithoutAPlaceTakesItsFallbackTitle() throws {
        func label(_ json: String) throws -> String {
            try JSONDecoder.memoBook.decode(ChatContextStep.self, from: Data(json.utf8)).label
        }
        XCTAssertEqual(try label(#"{"id":"a","number":4,"fallbackTitle":"Une nuit"}"#), "Étape 4 · Une nuit")
        XCTAssertEqual(
            try label(#"{"id":"a","number":4,"placeName":"Ubud","fallbackTitle":"Une nuit"}"#), "Étape 4 · Ubud")
        XCTAssertEqual(try label(#"{"id":"a","number":4}"#), "Étape 4")
    }

    /// Un temps ou un classement que cette version ne connaît pas ne casse pas
    /// le fil — même parti que `Status.unknown`.
    func testUnknownPhaseAndDispositionSurvive() throws {
        let json = Data(
            """
            { "id": "m", "author": "traveller", "body": { "kind": "text", "text": "x" },
              "sentAt": "2026-09-21T08:00:00.000Z", "disposition": "dream" }
            """.utf8)
        let message = try JSONDecoder.memoBook.decode(ChatMessage.self, from: json)
        XCTAssertEqual(message.disposition, .unknown("dream"))

        let phase = try JSONDecoder.memoBook.decode(TranscriptCard.Phase.self, from: Data("\"dreaming\"".utf8))
        XCTAssertEqual(phase, .unknown("dreaming"))
    }

    /// Le contexte du voyage, tel que `serializeTripContext` le sert : la
    /// pastille lit le compte, la fiche lit les lignes. Un statut inconnu ne
    /// casse rien.
    func testDecodesTheTripContext() throws {
        let json = Data(
            """
            { "messages": [], "suggestions": [], "turn": { "status": "idle" },
              "now": "2026-09-28T10:00:00.000Z",
              "tripContext": {
                "status": "gathering", "filledCount": 2, "requiredCount": 5,
                "items": [
                  { "key": "departureCountry", "label": "Pays de départ", "value": "France",
                    "isRequired": true, "isFilled": true },
                  { "key": "companions", "label": "Compagnons de route", "value": null,
                    "isRequired": true, "isFilled": false }
                ] } }
            """.utf8)
        let update = try JSONDecoder.memoBook.decode(ChatThreadUpdate.self, from: json)
        let context = try XCTUnwrap(update.tripContext)
        XCTAssertTrue(context.isGathering)
        XCTAssertEqual(context.progress, 0.4, accuracy: 0.001)
        XCTAssertEqual(context.items.map(\.isFilled), [true, false])
        XCTAssertNil(context.items[1].value)

        let status = try JSONDecoder.memoBook.decode(ChatTripContext.Status.self, from: Data("\"paused\"".utf8))
        XCTAssertEqual(status, .unknown("paused"))
    }

    /// La suite du fil et le reçu d'un tour, tels que l'app les sonde et les reçoit.
    func testDecodesAnUpdateAndAReceipt() throws {
        let update = try JSONDecoder.memoBook.decode(
            ChatThreadUpdate.self,
            from: Data(
                """
                { "messages": [], "suggestions": [], "preview": null,
                  "turn": { "status": "idle" }, "now": "2026-09-21T18:03:02.418Z" }
                """.utf8)
        )
        XCTAssertEqual(update.turn, .idle)
        XCTAssertTrue(update.messages.isEmpty)

        let receipt = try JSONDecoder.memoBook.decode(
            ChatTurnReceipt.self,
            from: Data(
                """
                { "messages": [ { "id": "m9", "seq": 9, "author": "traveller", "body": { "kind": "text", "text": "…" },
                                  "sentAt": "2026-09-21T18:03:00.000Z" } ],
                  "turn": { "status": "replying", "messageId": "m9" }, "now": "2026-09-21T18:03:00.412Z" }
                """.utf8)
        )
        XCTAssertEqual(receipt.turn, .replying(messageId: "m9"))
        XCTAssertEqual(receipt.messages.first?.seq, 9)
        XCTAssertNil(receipt.dailyCredit, "Un serveur d'avant le crédit du jour : rien à compter.")
        XCTAssertNil(update.dailyCredit)
    }

    // MARK: - Le crédit du jour et le bouton d'une bulle (03/10/2026)

    /// Le crédit du jour voyage avec le fil, la suite du fil et le reçu — tel
    /// que `services/dailyCredit.ts` le sert.
    func testDecodesTheDailyCreditEverywhereItIsServed() throws {
        let credit = """
            "dailyCredit": { "isUnlimited": false, "limitMs": 120000, "usedMs": 48000,
              "remainingMs": 72000, "textMsPerCharacter": 75, "warningRemainingMs": 30000,
              "urgentRemainingMs": 5000, "day": "2026-10-03", "resetsAt": "2026-10-03T22:00:00.000Z" }
            """
        let thread = try JSONDecoder.memoBook.decode(
            ChatThread.self,
            from: Data((#"{ "id": "t", "title": "T", "context": { "tripId": "t" }, "# + credit + "}").utf8)
        )
        XCTAssertEqual(thread.dailyCredit?.remainingMs, 72_000)
        XCTAssertEqual(thread.dailyCredit?.day, "2026-10-03")
        XCTAssertNotNil(thread.dailyCredit?.resetsAt)

        let update = try JSONDecoder.memoBook.decode(
            ChatThreadUpdate.self,
            from: Data(
                (#"{ "messages": [], "suggestions": [], "turn": { "status": "idle" }, "now": "2026-10-03T10:00:00.000Z", "#
                    + credit + "}").utf8
            )
        )
        XCTAssertEqual(update.dailyCredit?.usedMs, 48_000)

        let receipt = try JSONDecoder.memoBook.decode(
            ChatTurnReceipt.self,
            from: Data((#"{ "messages": [], "turn": { "status": "idle" }, "now": "2026-10-03T10:00:00.000Z", "# + credit + "}").utf8)
        )
        XCTAssertEqual(receipt.dailyCredit?.textMsPerCharacter, 75)
    }

    /// Un crédit illisible ne coûte jamais le fil : la barre ne compte pas,
    /// le serveur tranche.
    func testAnUnreadableCreditDoesNotBreakTheThread() throws {
        let thread = try JSONDecoder.memoBook.decode(
            ChatThread.self,
            from: Data(#"{ "id": "t", "title": "T", "context": { "tripId": "t" }, "dailyCredit": "beaucoup" }"#.utf8)
        )
        XCTAssertNil(thread.dailyCredit)
    }

    /// Le bouton d'une bulle de MEMO : une clé optionnelle du message, jamais
    /// un `body.kind` — un genre inconnu survit en `.unknown`, un bouton
    /// illisible laisse la bulle intacte, et le message aller-retour le garde.
    func testDecodesTheCallToActionOfABubble() throws {
        let json = Data(
            """
            [
              { "id": "a", "seq": 1, "author": "memo", "body": { "kind": "text", "text": "Quelle journée !" },
                "sentAt": "2026-10-03T20:00:00.000Z",
                "callToAction": { "id": "daily_credit_subscribe", "kind": "subscribe", "label": "Raconter sans limite",
                                  "eyebrow": "Crédit du jour épuisé", "dismissible": true } },
              { "id": "b", "seq": 2, "author": "memo", "body": { "kind": "text", "text": "Un jour." },
                "sentAt": "2026-10-03T20:00:01.000Z",
                "callToAction": { "id": "future", "kind": "open_map", "label": "Voir la carte" } },
              { "id": "c", "seq": 3, "author": "memo", "body": { "kind": "text", "text": "Toujours là." },
                "sentAt": "2026-10-03T20:00:02.000Z", "callToAction": { "kind": 42 } },
              { "id": "d", "seq": 4, "author": "memo", "body": { "kind": "text", "text": "Sans bouton." },
                "sentAt": "2026-10-03T20:00:03.000Z" }
            ]
            """.utf8)
        let messages = try JSONDecoder.memoBook.decode([ChatMessage].self, from: json)

        XCTAssertEqual(messages[0].callToAction, .dailyCreditSubscribe)
        XCTAssertEqual(messages[1].callToAction?.kind, .unknown("open_map"))
        XCTAssertEqual(messages[1].callToAction?.kind.isSupported, false)
        XCTAssertTrue(messages[1].callToAction?.dismissible ?? false, "« Ignorer » par défaut.")
        XCTAssertNil(messages[2].callToAction, "Un bouton illisible : la bulle reste, sans bouton.")
        XCTAssertEqual(messages[2].spokenText, "Toujours là.")
        XCTAssertNil(messages[3].callToAction)

        let roundTrip = try JSONDecoder.memoBook.decode(
            ChatMessage.self,
            from: JSONEncoder.memoBook.encode(messages[0])
        )
        XCTAssertEqual(roundTrip.callToAction, .dailyCreditSubscribe)
    }

    /// L'étape manquante (19/10/2026) : le seul bouton qui **parle** au lieu
    /// d'ouvrir un écran. Son libellé doit rester au caractère près celui du
    /// catalogue serveur — c'est sur cette égalité que le serveur reconnaît
    /// une commande, et ne la décompte pas du crédit du jour.
    func testDecodesTheMissingDayButton() throws {
        let json = Data(
            """
            [
              { "id": "a", "seq": 1, "author": "memo", "body": { "kind": "text", "text": "Il me manque le mercredi 26 août." },
                "sentAt": "2026-10-19T09:00:00.000Z",
                "callToAction": { "id": "fill_missing_day", "kind": "fill_missing_day",
                                  "label": "Compléter l’étape manquante", "eyebrow": "Suggestions",
                                  "dismissible": true } }
            ]
            """.utf8)
        let messages = try JSONDecoder.memoBook.decode([ChatMessage].self, from: json)

        XCTAssertEqual(messages[0].callToAction?.kind, .fillMissingDay)
        XCTAssertTrue(messages[0].callToAction?.kind.isSupported ?? false)
        XCTAssertEqual(messages[0].callToAction?.label, ChatCopy.CallToAction.fillMissingDay)
        XCTAssertEqual(ChatCallToAction.Kind.fillMissingDay.rawValue, "fill_missing_day")
    }

    /// « Ça me convient » ne rend plus que le souvenir : les étapes offertes
    /// d'un ancien serveur sont ignorées.
    func testAValidationIgnoresTheOldOfferedSteps() throws {
        let json = Data(
            """
            { "entry": { "id": "e1", "memoId": "m", "kind": "audio", "status": "ready", "redactionStatus": "ready",
                         "capturedAt": "2026-10-03T10:00:00.000Z", "createdAt": "2026-10-03T10:00:00.000Z" },
              "offeredSteps": 3, "remainingSteps": 1 }
            """.utf8)
        let validation = try JSONDecoder.memoBook.decode(EntryValidation.self, from: json)
        XCTAssertEqual(validation.entry.id, "e1")
    }

    /// Un tour qui attend le crédit de demain n'est ni envoyé, ni en échec.
    func testWaitingForCreditIsNeitherSentNorFailed() {
        let delivery = ChatDelivery.waitingForCredit(until: nil)
        XCTAssertTrue(delivery.isWaitingForCredit)
        XCTAssertFalse(delivery.hasFailed)
        XCTAssertFalse(ChatDelivery.failed("non").isWaitingForCredit)
    }

    /// Un tour qui attend l'illimité n'attend pas demain, et n'a pas échoué.
    func testWaitingForUnlimitedIsNeitherTomorrowNorFailed() {
        let delivery = ChatDelivery.waitingForUnlimited
        XCTAssertTrue(delivery.isWaitingForUnlimited)
        XCTAssertFalse(delivery.isWaitingForCredit)
        XCTAssertFalse(delivery.hasFailed)
        XCTAssertFalse(ChatDelivery.waitingForCredit(until: nil).isWaitingForUnlimited)
    }
}
