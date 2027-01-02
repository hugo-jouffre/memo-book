import MemoBookCore
@testable import MemoBookFeature
import XCTest

/// La feuille des co-voyageurs, ouverte depuis l'accueil du voyage (T341) :
/// elle porte seule ses erreurs, et l'accueil attend son dernier geste pour
/// relire les visages.
@MainActor
final class TripCompanionsTests: XCTestCase {
    private struct Refused: LocalizedError {
        var errorDescription: String? { "Refusé." }
    }

    /// Un retrait refusé : la ligne revient **et** le refus se lit encore après
    /// la relecture.
    func testARefusedRemovalBringsTheLineBackAndSaysWhy() async throws {
        let model = TripSettingsModel(tripId: "rome", removeCompanion: { _, _ in throw Refused() })
        await model.load()
        let guest = try XCTUnwrap(model.settings?.companions.first { !$0.isOwner })

        model.remove(guest)
        XCTAssertEqual(model.settings?.companions.contains { $0.id == guest.id }, false)
        await model.settle()

        XCTAssertEqual(model.settings?.companions.contains { $0.id == guest.id }, true)
        XCTAssertEqual(model.errorMessage, "Refusé.")
    }

    /// `settle` ne rend la main qu'une fois le retrait arrivé au serveur.
    func testSettleWaitsForTheRemovalToReachTheServer() async throws {
        var removed: [String] = []
        let model = TripSettingsModel(
            tripId: "rome",
            removeCompanion: { _, id in
                try await Task.sleep(for: .milliseconds(20))
                removed.append(id)
                var updated = TripSettings.fixture
                updated.companions.removeAll { $0.id == id }
                return updated
            }
        )
        await model.load()
        let guest = try XCTUnwrap(model.settings?.companions.first { !$0.isOwner })

        model.remove(guest)
        await model.settle()

        XCTAssertEqual(removed, [guest.id])
        XCTAssertNil(model.errorMessage)
    }
}
