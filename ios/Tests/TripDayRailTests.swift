import MemoBookCore
import XCTest

/// **Le rail des jours met en avant l'étape qu'on lit** (T294).
///
/// La règle est seule testable sans écran : le dessin, lui, se juge à l'œil.
/// Jumeau de `TripDayRailTest.kt`, cas pour cas.
final class TripDayRailTests: XCTestCase {
    private func marks(_ tops: [Double]) -> [TripDayRail.Mark] {
        tops.enumerated().map { TripDayRail.Mark(id: "step-\($0.offset + 1)", top: $0.element) }
    }

    func testSansEtapeLeRailNeMontreRien() {
        XCTAssertNil(TripDayRail.active(in: [], crossing: 100))
    }

    func testLaPremiereEstEnAvantTantQueRienNAFranchiLaLigne() {
        // À l'ouverture, la photo occupe le haut et toutes les étapes sont
        // dessous. Un rail qui n'indiquerait rien se lirait comme cassé.
        let actif = TripDayRail.active(in: marks([420, 700, 980]), crossing: 100)

        XCTAssertEqual(actif, "step-1")
    }

    func testCElleQuOnLitEtNonLaSuivante() {
        // Deux étapes sont passées au-dessus de la ligne : c'est la dernière
        // des deux qu'on est en train de lire.
        let actif = TripDayRail.active(in: marks([-300, 40, 360]), crossing: 100)

        XCTAssertEqual(actif, "step-2")
    }

    func testUneEtapePileSurLaLigneCompteCommeLue() {
        // La borne est fermée : une étape dont le haut touche la ligne est
        // déjà celle qu'on lit, sinon le rail hésiterait d'un pixel.
        XCTAssertEqual(TripDayRail.active(in: marks([-200, 100]), crossing: 100), "step-2")
    }

    func testLaDerniereResteEnAvantEnBasDuRecit() {
        // Tout est passé au-dessus : on lit la fin, et le rail le dit.
        let actif = TripDayRail.active(in: marks([-900, -600, -220]), crossing: 100)

        XCTAssertEqual(actif, "step-3")
    }

    func testLOrdreDesReperesNEstPasSuppose() {
        // La vue peut les mesurer dans le désordre, un filtre peut les
        // réordonner : la règle trie plutôt que de faire confiance.
        let desordre = [
            TripDayRail.Mark(id: "c", top: 360),
            TripDayRail.Mark(id: "a", top: -300),
            TripDayRail.Mark(id: "b", top: 40),
        ]

        XCTAssertEqual(TripDayRail.active(in: desordre, crossing: 100), "b")
    }

    func testUneSeuleEtapeEstToujoursCelleQuOnLit() {
        XCTAssertEqual(TripDayRail.active(in: marks([900]), crossing: 100), "step-1")
        XCTAssertEqual(TripDayRail.active(in: marks([-900]), crossing: 100), "step-1")
    }
}
