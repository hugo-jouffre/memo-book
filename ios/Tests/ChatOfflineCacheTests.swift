import MemoBookCore
@testable import MemoBookFeature
import MemoBookNetworking
import XCTest

/// T327 (Hugo, 09/12/2026) : « sans internet, la conversation ne doit pas être
/// vide : présenter les 10 derniers messages ».
///
/// La promesse date du 08/10/2026 et elle est écrite dans `ios/CLAUDE.md` : le
/// fil garde ses trente derniers messages **arrivés**, et c'est eux qu'il
/// rouvre sans réseau, sous le bandeau « hors ligne ». Elle tient sur trois
/// pièces, et **aucune n'était vérifiée avec les deux autres** :
///
/// 1. ce qu'on garde — ``ChatThread/forOfflineCache()`` ;
/// 2. le disque — ``ContentCache``, qui encode et relit ;
/// 3. ce qu'on rouvre — ``ChatThread/offline(cached:trip:)``.
///
/// Chacune pouvait donc cesser de jouer son rôle sans que rien ne rougisse.
/// C'est le pire cas de figure pour ce genre de promesse : un fil qui s'ouvre
/// vide ne ressemble pas à une panne, il ressemble à une conversation qu'on
/// n'a jamais eue.
///
/// Le dernier cas enchaîne les trois comme `AppDependencies` les enchaîne :
/// une lecture en ligne, puis une ouverture sans réseau. C'est **lui** qui
/// tient la promesse de bout en bout ; les trois premiers servent à dire
/// laquelle des pièces a lâché quand il rougit.
@MainActor
final class ChatOfflineCacheTests: XCTestCase {
    private let tripId = "rome"
    private let trip = Trip(id: "rome", title: "Rome", stage: .ongoing)

    // MARK: - 1. Ce qu'on garde

    func testWhatIsKeptHoldsTheMessagesThatArrived() {
        let kept = richThread().forOfflineCache()

        XCTAssertFalse(
            kept.messages.isEmpty,
            "Un fil plein qui ne garde rien, c'est la conversation vide de T327."
        )
        XCTAssertTrue(
            kept.messages.allSatisfy { $0.delivery == .sent },
            "Ce qui est en route est gardé par la file des envois, pas ici."
        )
        XCTAssertFalse(
            kept.messages.contains { $0.id.hasPrefix(ChatModel.localNoticePrefix) },
            "Une bulle que l'app s'est posée à elle-même mentirait, relue demain."
        )
        XCTAssertTrue(kept.suggestions.isEmpty, "Sans serveur, rien ne répondrait à une puce.")
    }

    /// Le plafond existe pour que le cache ne grossisse pas sans fin. Dix
    /// suffisent à l'écran ; on en garde trente, et ce sont les **derniers**.
    func testOnlyTheLastOnesAreKept() {
        var thread = richThread()
        thread.messages = (0..<(ChatThread.cachedMessageCount + 12)).map {
            ChatMessage(id: "m-\($0)", author: .memo, body: .text("Message \($0)"), sentAt: .now)
        }

        let kept = thread.forOfflineCache()

        XCTAssertEqual(kept.messages.count, ChatThread.cachedMessageCount)
        XCTAssertEqual(kept.messages.last?.id, "m-\(ChatThread.cachedMessageCount + 11)")
    }

    // MARK: - 2. Le disque

    /// **Le maillon qu'on ne voit jamais casser.** ``ContentCache`` avale une
    /// erreur d'encodage comme une erreur de décodage : dans les deux cas elle
    /// n'écrit rien, ou rend `nil`, sans un mot. Un champ qui ne traverse plus
    /// ne se signale donc que par un fil vide, des semaines plus tard.
    func testTheKeptThreadSurvivesTheDisk() async {
        let cache = ContentCache(directory: temporaryDirectory())
        let kept = richThread().forOfflineCache()

        await cache.write(.chat(tripId), kept)
        let reread = await cache.read(.chat(tripId), as: ChatThread.self)

        XCTAssertNotNil(reread, "Écrit puis illisible : le cache existe et ne sert à rien.")
        XCTAssertEqual(reread?.messages.count, kept.messages.count)
        XCTAssertEqual(reread?.messages.map(\.id), kept.messages.map(\.id))
        XCTAssertEqual(reread?.messages.map(\.body), kept.messages.map(\.body), "Vocal, fiche et photos compris.")
        XCTAssertEqual(reread?.title, kept.title)
        XCTAssertEqual(reread?.context, kept.context)
    }

    // MARK: - 3. Ce qu'on rouvre

    func testTheReopenedThreadCarriesTheKeptMessages() {
        let kept = richThread().forOfflineCache()

        let opened = ChatThread.offline(cached: kept, trip: trip)

        XCTAssertEqual(opened.messages.map(\.id), kept.messages.map(\.id))
        XCTAssertFalse(opened.isEmpty, "`isEmpty` décide d'afficher le mot d'accueil à la place du fil.")
        XCTAssertFalse(opened.canClear, "Personne n'efface un fil qu'on ne tient pas.")
    }

    // MARK: - 4. La chaîne entière

    /// Une lecture en ligne, puis une ouverture sans réseau, enchaînées comme
    /// `AppDependencies.chatModel(tripId:stepId:)` les enchaîne : `remember`
    /// écrit ce que le fil vient de lire, `offlineThread` le rouvre.
    func testTheWholeChainFromOneReadToTheNextOpening() async {
        let cache = ContentCache(directory: temporaryDirectory())
        let served = richThread()

        // Ce que fait `transport.remember` après une lecture réussie.
        await cache.write(.chat(tripId), served.forOfflineCache())

        // Ce que fait `transport.offlineThread` au prochain lancement, sans réseau.
        guard let cached = await cache.read(.chat(tripId), as: ChatThread.self) else {
            return XCTFail("Rien à rouvrir : le fil s'ouvrira sur le seul mot d'accueil.")
        }
        let opened = ChatThread.offline(cached: cached, trip: trip)

        XCTAssertGreaterThanOrEqual(
            opened.messages.count,
            10,
            "T327 demande les dix derniers messages, et le fil d'essai en a davantage."
        )
        XCTAssertEqual(
            opened.messages.suffix(10).map(\.id),
            served.forOfflineCache().messages.suffix(10).map(\.id),
            "Les dix derniers qu'on rouvre sont les dix derniers qu'on a lus."
        )
    }

    // MARK: - 5. La règle d'ouverture elle-même

    private var offline: APIError { .transport(URLError(.notConnectedToInternet), url: nil) }

    func testWithoutNetworkTheKeptThreadIsWhatOpens() async {
        let cache = ContentCache(directory: temporaryDirectory())
        await cache.write(.chat(tripId), richThread().forOfflineCache())

        let opened = await ChatOfflineOpening.thread(
            after: offline,
            tripId: tripId,
            outbox: RecordingOutbox(),
            content: cache
        )

        XCTAssertEqual(opened?.isEmpty, false)
    }

    /// **Le défaut que T327 a fait sortir.** La fiche d'un voyage créé hors
    /// ligne passait devant le fil gardé, et la conversation s'ouvrait sur le
    /// seul bonjour de MEMO. Or un fil gardé ne peut venir que du serveur :
    /// s'il y en a un, le voyage existe là-bas, et la fiche locale ment.
    func testAPendingTripNoLongerHidesTheKeptThread() async throws {
        let outbox = RecordingOutbox()
        outbox.debugSetOffline(true)
        let trip = try await outbox.saveTrip(TripDraft(title: "Lisbonne"))
        let pending = outbox.localTrip(trip.id)
        XCTAssertNotNil(pending, "Le cas n'a de sens que si la fiche est là.")

        let cache = ContentCache(directory: temporaryDirectory())
        await cache.write(.chat(trip.id), richThread(for: trip.id).forOfflineCache())

        let opened = await ChatOfflineOpening.thread(
            after: offline,
            tripId: trip.id,
            outbox: outbox,
            content: cache
        )

        XCTAssertEqual(opened?.isEmpty, false, "Trois semaines de voyage ne disparaissent pas derrière une fiche périmée.")
    }

    /// L'autre moitié de la même règle : sans rien de gardé, un voyage que le
    /// serveur n'a jamais vu s'ouvre bien comme un voyage neuf, avec sa puce
    /// d'ouverture.
    func testATripTheServerNeverSawStillOpensOnMemosGreeting() async throws {
        let outbox = RecordingOutbox()
        outbox.debugSetOffline(true)
        let trip = try await outbox.saveTrip(TripDraft(title: "Lisbonne"))

        let opened = await ChatOfflineOpening.thread(
            after: offline,
            tripId: trip.id,
            outbox: outbox,
            content: ContentCache(directory: temporaryDirectory())
        )

        XCTAssertEqual(opened?.isEmpty, true)
        XCTAssertEqual(opened?.suggestions.map(\.id), ["context"])
    }

    /// Une panne du serveur ne se cache pas derrière un fil local, même avec
    /// un fil gardé sous la main : un 500 est une réponse, et une réponse
    /// mérite qu'on la montre.
    func testAServerAnswerStillShowsItsError() async {
        let cache = ContentCache(directory: temporaryDirectory())
        await cache.write(.chat(tripId), richThread().forOfflineCache())

        let opened = await ChatOfflineOpening.thread(
            after: APIError.server(statusCode: 500, code: nil, message: "Oups."),
            tripId: tripId,
            outbox: RecordingOutbox(),
            content: cache
        )

        XCTAssertNil(opened)
    }

    // MARK: - Le fil d'essai

    /// Le jeu d'essai de la conversation, qui porte ce qui traverse mal : des
    /// vocaux, des fiches de retranscription, des photos, un crédit du jour.
    /// Plus deux bulles qui ne doivent **pas** être gardées.
    private func richThread(for id: String? = nil) -> ChatThread {
        var thread = ChatThread.fixture(tripId: id ?? tripId)
        // De quoi en avoir plus de dix quoi que devienne le jeu d'essai : le
        // ticket parle de dix, et un cas qui rougirait parce que la
        // conversation d'essai a maigri ne dirait rien de la promesse.
        thread.messages += (0..<12).map {
            ChatMessage(id: "dit-\($0)", author: .memo, body: .text("Et puis \($0)."), sentAt: .now)
        }
        thread.messages.append(
            ChatMessage(
                id: "en-route",
                author: .traveller,
                body: .text("Ce texte n'est pas encore parti."),
                sentAt: .now,
                delivery: .sending
            )
        )
        thread.messages.append(
            ChatMessage(
                id: ChatModel.localNoticePrefix + "2026-12-09",
                author: .memo,
                body: .text("Reviens demain."),
                sentAt: .now
            )
        )
        return thread
    }

    private func temporaryDirectory() -> URL {
        let url = FileManager.default.temporaryDirectory
            .appending(path: "chat-offline-\(UUID().uuidString)", directoryHint: .isDirectory)
        addTeardownBlock { try? FileManager.default.removeItem(at: url) }
        return url
    }
}
