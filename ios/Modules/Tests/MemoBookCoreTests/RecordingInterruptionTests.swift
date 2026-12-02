import MemoBookCore
import XCTest

/// **Ce qu'un vocal devient quand le système l'interrompt** (T323).
///
/// La règle est la seule part qui se teste sans micro ; le reste — la session
/// audio, le mode d'arrière-plan — se vérifie sur un téléphone.
final class RecordingInterruptionTests: XCTestCase {
    private typealias Interruption = RecordingInterruption

    func testUnAppelSuspendUnVocalQuiTournait() {
        XCTAssertEqual(Interruption.decide(.began, pausedBy: nil), .suspend)
    }

    /// Déjà suspendu : il n'y a rien à suspendre une seconde fois.
    func testUneInterruptionSurUnVocalDejaEnPauseNeChangeRien() {
        XCTAssertEqual(Interruption.decide(.began, pausedBy: .traveller), .stayPaused)
        XCTAssertEqual(Interruption.decide(.began, pausedBy: .interruption), .stayPaused)
    }

    func testLaFinDUnAppelRendLaParoleAuVocalQuIlAvaitCoupe() {
        XCTAssertEqual(Interruption.decide(.ended(shouldResume: true), pausedBy: .interruption), .resume)
    }

    /// ⚠️ **Le cas qui justifie de savoir *pourquoi* on est en pause.** Le
    /// voyageur met son vocal en pause, un appel arrive, et iOS dit « tu peux
    /// reprendre » en raccrochant. Reprendre enregistrerait ce qu'il n'a pas
    /// voulu enregistrer, et personne ne le lui dirait.
    func testUnePauseDuVoyageurNeSeDefaitPasToutSeule() {
        XCTAssertEqual(Interruption.decide(.ended(shouldResume: true), pausedBy: .traveller), .stayPaused)
    }

    /// Sans l'aval du système, le micro est encore pris ailleurs : reprendre
    /// échouerait sans bruit, et la barre repartirait sur un fichier qui ne
    /// grandit plus.
    func testSansLAvalDuSystemeOnNeReprendPas() {
        XCTAssertEqual(Interruption.decide(.ended(shouldResume: false), pausedBy: .interruption), .stayPaused)
        XCTAssertEqual(Interruption.decide(.ended(shouldResume: false), pausedBy: .traveller), .stayPaused)
    }

    /// Une fin d'interruption sur un vocal qui n'a jamais été suspendu : rien
    /// à reprendre. Ça n'arrive pas en pratique, et ça ne doit pas relancer un
    /// enregistrement arrêté.
    func testUneFinSansPauseNeRelanceRien() {
        XCTAssertEqual(Interruption.decide(.ended(shouldResume: true), pausedBy: nil), .stayPaused)
        XCTAssertEqual(Interruption.decide(.ended(shouldResume: false), pausedBy: nil), .stayPaused)
    }
}
