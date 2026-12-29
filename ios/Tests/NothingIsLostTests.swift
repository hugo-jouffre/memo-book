import AVFoundation
import MemoBookCore
@testable import MemoBookFeature
import MemoBookNetworking
@testable import MemoBookRecording
import XCTest

/// T328 (Hugo, 09/12/2026) : « un texte ou un vocal pas encore envoyé ne doit
/// jamais être supprimé, même si l'app se ferme, si l'utilisateur perd
/// internet, ou même éteint son téléphone », et « les messages doivent
/// continuer d'être envoyés même quand l'app est fermée ».
///
/// Une app tuée ne se rejoue pas dans un test : ce qu'on vérifie, c'est que
/// **rien n'est tenu par la mémoire seule**. Un second objet, neuf, relit le
/// disque du premier, comme au lancement suivant.
@MainActor
final class NothingIsLostTests: XCTestCase {
    // MARK: - Le brouillon

    func testAnUnsentTextIsBackAtTheNextLaunch() async {
        let drafts = ComposerDraftStore(directory: folder())
        let before = ChatModel(transport: .local(tripId: "rome"), drafts: drafts)
        await before.load()
        before.draft = "On a mangé une glace pist"
        before.saveDraftNow()

        let after = ChatModel(transport: .local(tripId: "rome"), drafts: drafts)
        await after.load()

        XCTAssertEqual(after.draft, "On a mangé une glace pist")
        XCTAssertEqual(after.composer, .writing, "Le texte se voit, il n'attend pas derrière un bouton.")
    }

    /// Personne n'appelle `saveDraftNow` quand le téléphone s'éteint.
    func testTheDraftIsWrittenWithoutLeavingTheScreen() async throws {
        let drafts = ComposerDraftStore(directory: folder())
        let model = ChatModel(transport: .local(tripId: "rome"), drafts: drafts)
        await model.load()
        model.draft = "Bonjour"

        let deadline = ContinuousClock.now + .seconds(3)
        while drafts.text() == nil, ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(drafts.text()?.text, "Bonjour")
    }

    func testASentTextDoesNotComeBack() async {
        let drafts = ComposerDraftStore(directory: folder())
        let model = ChatModel(transport: .local(tripId: "rome"), drafts: drafts)
        await model.load()
        model.draft = "Bonjour"
        model.saveDraftNow()
        model.sendDraft()

        XCTAssertNil(drafts.text())
    }

    func testAMissingDraftIsNotErasedBeforeItIsRead() {
        let drafts = ComposerDraftStore(directory: folder())
        drafts.save(ComposerTextDraft(text: "Gardé"))
        // L'écran s'en va avant d'avoir chargé.
        ChatModel(transport: .local(tripId: "rome"), drafts: drafts).teardown()
        XCTAssertEqual(drafts.text()?.text, "Gardé")
    }

    // MARK: - Le vocal

    /// **Le téléphone s'éteint en plein vocal** : le fichier est coupé n'importe
    /// où, trame entamée comprise.
    func testAVoiceNoteCutMidSentenceIsStillThere() async throws {
        let draft = VoiceDraft(directory: folder())
        try draft.open(at: Date(timeIntervalSince1970: 1_000))
        let segment = try draft.nextSegment()
        try speak(2, into: segment)
        let whole = try Data(contentsOf: segment)
        try whole.prefix(whole.count * 3 / 4 + 7).write(to: segment)

        let recorder = AudioRecorder()
        XCTAssertTrue(recorder.restore(from: draft))
        XCTAssertTrue(recorder.isPaused, "Le micro ne se rouvre jamais tout seul.")
        XCTAssertEqual(recorder.elapsed, 1.5, accuracy: 0.3)

        let audio = try XCTUnwrap(try recorder.stop())
        XCTAssertEqual(audio.recordedAt, Date(timeIntervalSince1970: 1_000), "Le jour raconté, pas celui de la relance.")
        XCTAssertEqual(try length(of: audio.data), audio.duration, accuracy: 0.2)
        XCTAssertFalse(AudioRecorder().restore(from: draft), "Parti, il ne revient pas.")
    }

    /// Repris après une relance : deux morceaux, un seul vocal, dans l'ordre.
    func testAResumedVoiceNoteIsOneFile() async throws {
        let draft = VoiceDraft(directory: folder())
        try draft.open(at: .now)
        try speak(1, into: draft.nextSegment())
        try speak(2, into: draft.nextSegment())
        // L'app est morte avant la première trame d'un troisième.
        _ = try draft.nextSegment()

        let recorder = AudioRecorder()
        XCTAssertTrue(recorder.restore(from: draft))
        let audio = try XCTUnwrap(try recorder.stop())

        XCTAssertEqual(try length(of: audio.data), 3, accuracy: 0.3)
        XCTAssertEqual(audio.mimeType, "audio/mp4")
    }

    func testTheConversationReopensOnTheVoiceNote() async throws {
        let drafts = ComposerDraftStore(directory: folder())
        try drafts.voice.open(at: .now)
        try speak(1, into: drafts.voice.nextSegment())

        let model = ChatModel(transport: .local(tripId: "rome"), drafts: drafts)
        await model.load()

        XCTAssertEqual(model.composer, .speaking)
        XCTAssertTrue(model.recorder.isPaused)
        XCTAssertFalse(model.capturedLevels.isEmpty, "Sa forme d'onde se relit avec lui.")

        model.cancelRecording()
        XCTAssertFalse(AudioRecorder().restore(from: drafts.voice), "Jeté exprès, il ne revient pas.")
    }

    // MARK: - La file

    /// L'app tuée **pendant** l'envoi : la file du lancement suivant l'a.
    func testATurnIsOnTheDiskWhileItLeaves() async throws {
        let store = PendingRecordingStore.temporary()
        let gate = Gate()
        let outbox = RecordingOutbox(store: store) { _, _ in
            await gate.wait()
            return ChatTurnReceipt(messages: [], turn: .idle, now: .now)
        }
        let sending = Task { await outbox.submit(turn("a"), to: "rome") }
        await gate.reached()

        let onDisk = await store.all().map(\.id)
        XCTAssertEqual(onDisk, ["a"])
        XCTAssertEqual(outbox.pending, 0, "Il part : l'accueil ne doit pas le dire en attente.")

        // Un vidage pendant ce temps ne l'envoie pas une seconde fois.
        await outbox.flush()
        await gate.open()
        _ = await sending.value

        let calls = await gate.calls
        XCTAssertEqual(calls, 1)
        let left = await store.count()
        XCTAssertEqual(left, 0)
    }

    func testWhatIsLeftIsHandedToTheSystem() async throws {
        let store = PendingRecordingStore.temporary()
        try await store.enqueue(
            PendingTurn(id: "demain", tripId: "rome", kind: .text, text: "…", recordedAt: .now,
                        waitingForCreditUntil: .now.addingTimeInterval(3_600)),
            files: []
        )
        let handed = Box()
        let outbox = RecordingOutbox(store: store, handOver: { turn, _ in await handed.add(turn.id) })
        outbox.debugSetOffline(true)
        await outbox.submit(turn("a"), to: "rome")

        await outbox.enterBackground()

        let ids = await handed.ids
        XCTAssertEqual(ids, ["a"], "Ce qui attend le crédit de demain serait refusé : il reste.")

        // Confié n'est pas arrivé : la fiche reste jusqu'à la réponse.
        XCTAssertEqual(outbox.pending, 1)
        await outbox.noteBackgroundArrival(of: "a", receipt: nil)
        XCTAssertEqual(outbox.pending, 0)
        XCTAssertEqual(outbox.lastDelivery?.state, .sent)

        // iOS peut le redire : ça ne compte pas deux fois.
        await outbox.noteBackgroundArrival(of: "a", receipt: nil)
        XCTAssertEqual(outbox.deliveries, 1)
    }

    /// Ce qu'on donne à iOS est une requête complète, session comprise.
    func testTheBackgroundRequestCarriesEverything() async throws {
        let api = MemoBookAPIClient(
            configuration: .localDevelopment,
            tokenStore: InMemoryTokenStore(token: "appareil"),
            sessionStore: InMemoryTokenStore(token: "ma-session")
        )
        let prepared = try await api.prepareChatTurn(tripId: "rome", turn: ChatTransport.payload(of: turn("a")))
        let upload = try XCTUnwrap(prepared)

        XCTAssertEqual(upload.request.httpMethod, "POST")
        XCTAssertEqual(upload.request.url?.path(), "/v1/trips/rome/chat")
        XCTAssertEqual(upload.request.value(forHTTPHeaderField: "Authorization"), "Bearer ma-session")
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: upload.body) as? [String: Any])
        XCTAssertEqual(json["id"] as? String, "a")
    }

    // MARK: - Outils

    private func turn(_ id: String) -> OutgoingTurn {
        OutgoingTurn(id: id, body: .text("Bonsoir", suggestionId: nil, entryId: nil))
    }

    private func folder() -> URL {
        let url = FileManager.default.temporaryDirectory.appending(path: "t328-\(UUID().uuidString)")
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        return url
    }

    /// Un son de `seconds` secondes, tel que le micro l'écrit : AAC en ADTS.
    private func speak(_ seconds: Double, into url: URL) throws {
        let file = try AVAudioFile(forWriting: url, settings: [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC), AVSampleRateKey: 44_100.0, AVNumberOfChannelsKey: 1,
        ])
        let frames = AVAudioFrameCount(44_100 * seconds)
        let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: frames))
        buffer.frameLength = frames
        let samples = try XCTUnwrap(buffer.floatChannelData?[0])
        for index in 0..<Int(frames) { samples[index] = 0.4 * sin(Float(index) * 0.06) }
        try file.write(from: buffer)
    }

    private func length(of data: Data) throws -> TimeInterval {
        let url = folder().appendingPathExtension("m4a")
        try data.write(to: url)
        defer { try? FileManager.default.removeItem(at: url) }
        let file = try AVAudioFile(forReading: url)
        return Double(file.length) / file.fileFormat.sampleRate
    }
}

private actor Box {
    private(set) var ids: [String] = []
    func add(_ id: String) { ids.append(id) }
}

/// Un envoi qu'on retient, pour regarder ce qui se passe pendant.
private actor Gate {
    private(set) var calls = 0
    private var isOpen = false

    func wait() async {
        calls += 1
        while !isOpen { try? await Task.sleep(for: .milliseconds(5)) }
    }

    func reached() async {
        while calls == 0 { try? await Task.sleep(for: .milliseconds(5)) }
    }

    func open() { isOpen = true }
}
