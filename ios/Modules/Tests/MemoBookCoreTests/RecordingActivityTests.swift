import XCTest

@testable import MemoBookCore

/// **Ce que la Dynamic Island montre pendant qu'on parle** (T323).
///
/// Comme pour ``RecordingInterruption``, seule la règle se teste ici : le
/// dessin de l'îlot et sa cadence de rafraîchissement se vérifient sur un
/// téléphone, et nulle part ailleurs.
final class RecordingActivityTests: XCTestCase {
    private typealias Activity = RecordingActivity

    // MARK: - Le chrono

    /// ⚠️ **Le cas qui justifie de ne pas envoyer la durée.** L'îlot compte
    /// depuis une date ; cette date, c'est « maintenant moins ce que le
    /// fichier contient », pauses déduites. Vingt secondes capturées en deux
    /// minutes de feuille ouverte doivent donner vingt secondes.
    func testLeChronoPartDeCeQueLeFichierContient() {
        let maintenant = Date(timeIntervalSince1970: 1_000_000)
        let depart = Activity.countingFrom(elapsed: 20, now: maintenant)

        XCTAssertEqual(maintenant.timeIntervalSince(depart), 20, accuracy: 0.001)
    }

    /// Une durée négative n'existe pas, et la laisser passer ferait partir le
    /// chrono dans le futur — il afficherait alors un compte à rebours.
    func testUneDureeNegativeNeFaitPasReculerLeChrono() {
        let maintenant = Date(timeIntervalSince1970: 1_000_000)

        XCTAssertEqual(Activity.countingFrom(elapsed: -5, now: maintenant), maintenant)
    }

    func testLeChronoFigeSeLitCommeSurLaFeuille() {
        // La feuille écrit « 0:06 », pas « 00:06 ».
        XCTAssertEqual(Activity.Copy.elapsedLabel(6), "0:06")
        XCTAssertEqual(Activity.Copy.elapsedLabel(72), "1:12")
        XCTAssertEqual(Activity.Copy.elapsedLabel(0), "0:00")
        XCTAssertEqual(Activity.Copy.elapsedLabel(-3), "0:00")
    }

    // MARK: - La frise

    func testLaFriseSeRemplitParLaDroite() {
        var frise: [Double] = []
        for niveau in [0.1, 0.2, 0.3] {
            frise = Activity.advancing(frise, with: niveau)
        }

        XCTAssertEqual(frise, [0.1, 0.2, 0.3])
    }

    /// ⚠️ **La plus ancienne tombe.** Sans ça, le tableau grossirait d'une
    /// barre par quart de seconde et traverserait les deux processus à chaque
    /// mise à jour.
    func testLaPlusAncienneTombeQuandLaPlaceManque() {
        let pleine = Array(repeating: 0.5, count: RecordingActivity.barCount)
        let avancee = Activity.advancing(pleine, with: 1)

        XCTAssertEqual(avancee.count, RecordingActivity.barCount)
        XCTAssertEqual(avancee.last, 1)
        XCTAssertEqual(avancee.first, 0.5)
    }

    func testUnNiveauHorsBornesEstRamene() {
        XCTAssertEqual(Activity.advancing([], with: 4.2), [1])
        XCTAssertEqual(Activity.advancing([], with: -1), [0])
    }

    /// ⚠️ **L'îlot s'ouvre sur sa largeur définitive.** Sans ce complément, il
    /// se remplit barre par barre pendant trois secondes, et ça se lit comme
    /// un défaut d'affichage. Les barres ajoutées valent zéro, c'est-à-dire la
    /// barre d'un silence — avant qu'on parle, il n'y avait pas de son.
    func testLaFriseOccupeToutDeSuiteLaPlaceQuElleGardera() {
        let complete = Activity.padded([0.4, 0.9])

        XCTAssertEqual(complete.count, RecordingActivity.barCount)
        XCTAssertEqual(complete.suffix(2), [0.4, 0.9])
        XCTAssertEqual(complete.prefix(RecordingActivity.barCount - 2).max(), 0)
    }

    func testUneFrisePleineNEstPasCompletee() {
        let pleine = (0..<RecordingActivity.barCount).map { Double($0) / 20 }

        XCTAssertEqual(Activity.padded(pleine), pleine)
    }

    // MARK: - Les mots

    func testLIlotNommeLeVoyageQuandOnLeConnait() {
        XCTAssertEqual(Activity.Copy.title(tripName: "Rome"), "Rome")
    }

    /// Sans voyage, « Ton carnet » — et non « MemoBook », déjà dit par l'icône
    /// que le système pose à côté. Un nom vide compte comme absent : le voyage
    /// du chat peut porter un titre que personne n'a saisi.
    func testSansVoyageLIlotDitTonCarnet() {
        XCTAssertEqual(Activity.Copy.title(tripName: nil), "Ton carnet")
        XCTAssertEqual(Activity.Copy.title(tripName: "   "), "Ton carnet")
    }

    func testLEtatSeLitCommeSousLaFriseDeLaFeuille() {
        XCTAssertEqual(Activity.Copy.status(isPaused: false), "MemoBook enregistre")
        XCTAssertEqual(Activity.Copy.status(isPaused: true), "En pause")
    }

    // MARK: - L'état transmis

    /// Une capture qui tourne ne transmet **pas** de durée : elle transmet la
    /// date dont le chrono part, et c'est le système qui compte.
    func testUneCaptureQuiTourneNEnvoiePasDeDuree() {
        let etat = RecordingActivityAttributes.ContentState.recording(levels: [0.5], elapsed: 12)

        XCTAssertNotNil(etat.countingFrom)
        XCTAssertNil(etat.pausedAt)
        XCTAssertFalse(etat.isPaused)
    }

    /// En pause, l'inverse : plus de date qui court, une durée figée. **Et les
    /// barres restent** — on n'efface pas ce qui a été dit, on l'éteint.
    func testUnePauseFigeLeChronoEtGardeLesBarres() {
        let etat = RecordingActivityAttributes.ContentState.paused(levels: [0.5, 0.8], elapsed: 12)

        XCTAssertNil(etat.countingFrom)
        XCTAssertEqual(etat.pausedAt, 12)
        XCTAssertTrue(etat.isPaused)
        XCTAssertEqual(etat.levels, [0.5, 0.8])
    }

    /// 🔴 **L'état traverse deux processus**, donc il se sérialise — et une
    /// extension restée en mémoire le temps d'une mise à jour de l'app doit
    /// pouvoir le relire. Un champ qu'on renomme ne fait aucun bruit : l'îlot
    /// se fige, et personne ne sait pourquoi.
    func testLEtatSeRelitTelQuIlEstEcrit() throws {
        let etat = RecordingActivityAttributes.ContentState.paused(levels: [0.2, 0.7], elapsed: 9)
        let data = try JSONEncoder().encode(etat)
        let relu = try JSONDecoder().decode(RecordingActivityAttributes.ContentState.self, from: data)

        XCTAssertEqual(relu, etat)
    }
}
