import XCTest

@testable import MemoBookCore

/// « Valider cette étape » : une nouvelle clé côté serveur ne doit jamais
/// faire échouer le décodage d'un voyage déjà installé — même parti pris que
/// `TripTests`' étape de voyage inconnue.
final class TripDetailTests: XCTestCase {
    private func decode(_ json: String) throws -> TripStep {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try decoder.decode(TripStep.self, from: Data(json.utf8))
    }

    func testValidatedAtDecodesWhenPresent() throws {
        let step = try decode(
            #"{"id":"s1","number":1,"companions":[],"validatedAt":"2026-08-28T18:00:00Z"}"#
        )
        XCTAssertNotNil(step.validatedAt)
    }

    func testValidatedAtDecodesAsNilWhenAbsent() throws {
        let step = try decode(#"{"id":"s1","number":1,"companions":[]}"#)
        XCTAssertNil(step.validatedAt)
    }

    /// Un serveur plus ancien ne sert pas `fallbackTitle` : l'écran s'ouvre
    /// quand même (T351).
    func testFallbackTitleDecodesAndMayBeAbsent() throws {
        let decoder = JSONDecoder()
        let served = #"{"id":"s1","number":4,"companions":[],"fallbackTitle":"Une nuit"}"#
        XCTAssertEqual(try decoder.decode(TripStep.self, from: Data(served.utf8)).fallbackTitle, "Une nuit")
        let older = #"{"id":"s1","number":4,"companions":[]}"#
        XCTAssertNil(try decoder.decode(TripStep.self, from: Data(older.utf8)).fallbackTitle)
    }

    func testValidatedKeepsEveryOtherFieldAndSetsTheDate() {
        let step = TripStep(id: "s1", number: 1, placeName: "Trastevere", fallbackTitle: "Un soir")
        let validated = step.validated(at: Date(timeIntervalSince1970: 0))

        XCTAssertEqual(validated.validatedAt, Date(timeIntervalSince1970: 0))
        XCTAssertEqual(validated.id, step.id)
        XCTAssertEqual(validated.placeName, step.placeName)
        XCTAssertEqual(validated.fallbackTitle, "Un soir")
        XCTAssertNil(step.validatedAt, "l'étape d'origine ne doit pas bouger : `validated()` en rend une copie")
    }
}
