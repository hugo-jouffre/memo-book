import XCTest

@testable import MemoBookCore

/// L'attente qui s'explique (T331) — le jumeau de `LongWaitTest.kt`, cas pour cas.
final class LongWaitTests: XCTestCase {
    /// Une attente ordinaire ne fait paraître aucun mot.
    func testAShortWaitStaysSilent() {
        XCTAssertNil(LongWait(elapsed: .zero).message())
        XCTAssertNil(LongWait(elapsed: .milliseconds(3_999)).message(LongWaitCopy.store))
    }

    func testALongWaitSpeaks() {
        XCTAssertEqual(LongWait(elapsed: .seconds(4)).message(), "Encore un instant…")
        XCTAssertEqual(LongWait(elapsed: .milliseconds(14_999)).message(), "Encore un instant…")
    }

    /// Le mot de l'écran passe devant le mot commun.
    func testTheScreenKnowsBetter() {
        XCTAssertEqual(
            LongWait(elapsed: .seconds(4)).message(LongWaitCopy.payment),
            "On confirme ton paiement…"
        )
    }

    /// Passé quinze secondes, tout le monde dit la même chose.
    func testAVeryLongWaitSaysSo() {
        let expected = "C’est plus long que prévu, on continue."
        XCTAssertEqual(LongWait(elapsed: .seconds(15)).message(), expected)
        XCTAssertEqual(LongWait(elapsed: .seconds(60)).message(LongWaitCopy.store), expected)
    }

    func testOnePhotoIsNotSeveral() {
        XCTAssertEqual(LongWaitCopy.photos(count: 1), "Ta photo part…")
        XCTAssertEqual(LongWaitCopy.photos(count: 3), "Tes photos partent…")
    }
}
