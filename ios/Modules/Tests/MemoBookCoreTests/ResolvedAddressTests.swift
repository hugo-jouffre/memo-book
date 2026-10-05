import XCTest

@testable import MemoBookCore

/// Une adresse choisie dans les suggestions se pose sur le brouillon sans rien
/// écraser de ce que Plans ne sait pas, et sans poser un pays où le carnet ne
/// part pas.
final class ResolvedAddressTests: XCTestCase {
    private let countries = [
        ShippingCountry(code: "FR", name: "France"),
        ShippingCountry(code: "BE", name: "Belgique"),
    ]

    func testAFullSuggestionFillsEveryLine() {
        let found = ResolvedAddress(
            number: "7", street: "Rue Simon Fryd", postalCode: "69007", city: "Lyon", countryCode: "fr"
        )
        let filled = PostalAddress().filled(with: found, countries: countries)

        XCTAssertEqual(filled.street, "7 Rue Simon Fryd")
        XCTAssertEqual(filled.postalCode, "69007")
        XCTAssertEqual(filled.city, "Lyon")
        XCTAssertEqual(filled.country, "FR")
        XCTAssertEqual(filled.countryName, "France")
    }

    func testAStreetWithoutNumberKeepsJustTheStreet() {
        let found = ResolvedAddress(street: "Rue Simon Fryd", city: "Lyon")
        XCTAssertEqual(PostalAddress().filled(with: found, countries: countries).street, "Rue Simon Fryd")
    }

    /// Une ville seule ne doit pas effacer la rue qu'on avait tapée.
    func testWhatThePlaceDoesNotKnowIsKept() {
        let draft = PostalAddress(street: "Lieu-dit Les Granges", postalCode: "01234", city: "", country: "FR")
        let filled = draft.filled(with: ResolvedAddress(city: "Lyon", countryCode: "FR"), countries: countries)

        XCTAssertEqual(filled.street, "Lieu-dit Les Granges")
        XCTAssertEqual(filled.postalCode, "01234")
        XCTAssertEqual(filled.city, "Lyon")
    }

    func testAnUndeliverableCountryLeavesTheMenuAlone() {
        let draft = PostalAddress(country: "FR")
        let found = ResolvedAddress(street: "Main Street", city: "Boston", countryCode: "US")
        XCTAssertEqual(draft.filled(with: found, countries: countries).country, "FR")
    }
}
