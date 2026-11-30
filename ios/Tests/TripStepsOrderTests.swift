import MemoBookCore
@testable import MemoBookFeature
import XCTest

/// **Les étapes se lisent de la plus récente à la plus ancienne** (T293).
///
/// L'ordre appartient au modèle et non à la vue : un `body` qui trie trie à
/// chaque image d'animation (`ios/CLAUDE.md`). Il se calcule aussi sur le
/// rang de l'étape (``TripStep/number``) plutôt que sur l'ordre où le serveur
/// les sert, qui n'est pas un contrat.
@MainActor
final class TripStepsOrderTests: XCTestCase {
    private func step(_ id: String, number: Int, country: String? = nil) -> TripStep {
        TripStep(
            id: id,
            number: number,
            destination: country.map { Destination(name: $0) }
        )
    }

    private func detail(_ steps: [TripStep]) -> TripDetail {
        TripDetail(trip: Trip(id: "cyclades", title: "Cyclades", stage: .ongoing), steps: steps)
    }

    private func model(_ steps: [TripStep]) async -> TripHomeModel {
        let model = TripHomeModel(tripId: "cyclades", source: { _ in self.detail(steps) })
        await model.load()
        return model
    }

    /// Le cas qui porte le ticket : la dernière étape vécue se lit en premier.
    func testTheMostRecentStepComesFirst() async {
        let model = await model([
            step("paros", number: 1),
            step("naxos", number: 2),
            step("ios", number: 3),
        ])

        XCTAssertEqual(model.visibleSteps.map(\.id), ["ios", "naxos", "paros"])
    }

    /// **L'ordre ne dépend pas de celui du serveur.** Servies à l'envers ou
    /// mélangées, les étapes se rangent sur leur rang.
    func testTheOrderIsComputedAndNotInherited() async {
        let melangees = await model([
            step("naxos", number: 2),
            step("ios", number: 3),
            step("paros", number: 1),
        ])

        XCTAssertEqual(melangees.visibleSteps.map(\.id), ["ios", "naxos", "paros"])
    }

    /// Filtrer ne doit pas défaire l'ordre : on garde moins d'étapes, dans le
    /// même sens.
    func testFilteringKeepsTheOrder() async {
        let model = await model([
            step("paros", number: 1, country: "Grèce"),
            step("rome", number: 2, country: "Italie"),
            step("ios", number: 3, country: "Grèce"),
        ])
        model.country = "Grèce"

        XCTAssertEqual(model.visibleSteps.map(\.id), ["ios", "paros"])
    }

    /// Un voyage sans étape ne rend rien, et ne plante pas.
    func testATripWithoutStepsRendersNothing() async {
        let model = await model([])

        XCTAssertTrue(model.visibleSteps.isEmpty)
    }
}
