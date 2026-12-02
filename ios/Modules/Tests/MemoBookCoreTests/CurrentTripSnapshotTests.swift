import XCTest

@testable import MemoBookCore

/// **Le voyage en cours, lisible hors de l'app** (T324).
///
/// Ce qui se teste ici est ce qui traverse les deux processus : le nom qu'on
/// dépose, et le fait qu'un dépôt identique ne redemande pas un redessin.
/// Qu'un widget lise vraiment ce conteneur ne se vérifie que sur un téléphone,
/// avec le groupe d'app activé.
final class CurrentTripSnapshotTests: XCTestCase {
    /// Un domaine à nous, vidé entre deux cas : `UserDefaults.standard`
    /// porterait les réglages de la machine qui lance les tests.
    private var defaults: UserDefaults!
    private var suite: String!

    override func setUp() {
        super.setUp()
        suite = "com.memobook.tests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
        defaults = nil
        suite = nil
        super.tearDown()
    }

    private func store() -> CurrentTripStore { CurrentTripStore(defaults: defaults) }

    private func trip(title: String, city: String?) -> Trip {
        Trip(
            id: "6f1c2e7a-3b2d-4c55-9a7e-0d4b8f2a1c90",
            title: title,
            destination: Destination(name: "Italie", countryCode: "IT", city: city),
            stage: .ongoing
        )
    }

    // MARK: - Le nom

    /// ⚠️ **La ville passe devant le titre.** « Rome » se lit d'un coup d'œil
    /// sur une tuile de 150 pt, « Rome entre frère et sœur » est une phrase.
    func testLaVillePasseDevantLeTitre() {
        let instantane = CurrentTripSnapshot(trip: trip(title: "Rome entre frère et sœur", city: "Rome"))

        XCTAssertEqual(instantane.name, "Rome")
    }

    /// Un voyage qui n'est pas situé dans une ville — un tour du monde — garde
    /// son titre : c'est tout ce qu'il a.
    func testSansVilleLeTitreReste() {
        XCTAssertEqual(CurrentTripSnapshot(trip: trip(title: "Notre tour du monde", city: nil)).name, "Notre tour du monde")
        XCTAssertEqual(CurrentTripSnapshot(trip: trip(title: "Notre tour du monde", city: "  ")).name, "Notre tour du monde")
    }

    func testLIdentifiantEstCeluiDuVoyage() {
        let voyage = trip(title: "Rome", city: "Rome")

        XCTAssertEqual(CurrentTripSnapshot(trip: voyage).tripId, voyage.id)
    }

    // MARK: - Le dépôt

    func testCeQuOnDeposeSeRelit() {
        let instantane = CurrentTripSnapshot(tripId: "abc", name: "Rome")
        XCTAssertTrue(store().write(instantane))

        XCTAssertEqual(store().read(), instantane)
    }

    /// 🔴 **Le même dépôt ne redemande pas de redessin.** WidgetKit a un
    /// budget de rafraîchissement par jour : le dépenser à redessiner la même
    /// tuile à chaque chargement de l'accueil la laisserait figée le jour où
    /// le voyage change vraiment.
    func testUnDepotIdentiqueNeDemandeAucunRedessin() {
        let instantane = CurrentTripSnapshot(tripId: "abc", name: "Rome")

        XCTAssertTrue(store().write(instantane))
        XCTAssertFalse(store().write(instantane))
        XCTAssertTrue(store().write(CurrentTripSnapshot(tripId: "abc", name: "Lisbonne")))
    }

    /// Plus de voyage en cours : la tuile cesse d'en nommer un. C'est aussi ce
    /// que fait la déconnexion — laisser « Rome » sur un écran d'accueil
    /// montrerait le voyage de quelqu'un d'autre.
    func testEffacerRendLaTuileMuette() {
        XCTAssertTrue(store().write(CurrentTripSnapshot(tripId: "abc", name: "Rome")))

        XCTAssertTrue(store().write(nil))
        XCTAssertNil(store().read())
        // Rien à effacer : rien à redessiner non plus.
        XCTAssertFalse(store().write(nil))
    }

    /// ⚠️ **Le groupe d'app peut manquer** — entitlement absent, capability
    /// pas encore activée sur l'App ID. La lecture n'a alors pas le droit
    /// d'échouer autrement qu'en ne sachant rien : la tuile dit « Raconter »
    /// sans nommer de voyage, et elle marche quand même.
    func testSansConteneurPartageLaTuileNeSaitRienEtNeCassePas() {
        let aveugle = CurrentTripStore(defaults: nil)

        XCTAssertNil(aveugle.read())
        XCTAssertFalse(aveugle.write(CurrentTripSnapshot(tripId: "abc", name: "Rome")))
        XCTAssertNil(aveugle.read())
    }

    /// Le format traverse deux processus : il se relit tel qu'il s'écrit.
    func testLInstantaneSeRelitTelQuIlEstEcrit() throws {
        let instantane = CurrentTripSnapshot(tripId: "abc", name: "Rome")
        let data = try JSONEncoder().encode(instantane)

        XCTAssertEqual(try JSONDecoder().decode(CurrentTripSnapshot.self, from: data), instantane)
    }
}
