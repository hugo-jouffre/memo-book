import XCTest

@testable import MemoBookCore

/// L'icône de connexion de l'accueil (T329). Jumeau : `HomeConnectionTest.kt`.
final class HomeConnectionTests: XCTestCase {
    func testNothingShowsWhenAllIsWell() {
        XCTAssertNil(HomeConnection(isOnline: true, waiting: 0, isRestored: false))
    }

    func testOnlyAMissingNetworkIsOffline() {
        XCTAssertEqual(HomeConnection(isOnline: false, waiting: 0, isRestored: false), .offline(waiting: 0))
        XCTAssertEqual(HomeConnection(isOnline: false, waiting: 2, isRestored: true), .offline(waiting: 2))
        XCTAssertEqual(
            HomeConnection(isOnline: true, waiting: 2, isRestored: false),
            .catchingUp(waiting: 2),
            "Le réseau est là : c'est le serveur qu'on attend (T318)."
        )
    }

    func testGreenWaitsForTheLastMessage() {
        XCTAssertEqual(HomeConnection(isOnline: true, waiting: 1, isRestored: true), .catchingUp(waiting: 1))
        XCTAssertEqual(HomeConnection(isOnline: true, waiting: 0, isRestored: true), .restored)
    }

    func testTheBadgeCountsOnlyWhatWaits() {
        XCTAssertNil(HomeConnection.offline(waiting: 0).badge)
        XCTAssertEqual(HomeConnection.offline(waiting: 3).badge, "3")
        XCTAssertEqual(HomeConnection.catchingUp(waiting: 120).badge, "99+")
        XCTAssertNil(HomeConnection.restored.badge)
    }

    func testEveryMessageSpeaksWithoutItsMarkup() {
        let all: [HomeConnection] = [
            .offline(waiting: 0), .offline(waiting: 1), .offline(waiting: 3),
            .catchingUp(waiting: 1), .catchingUp(waiting: 3), .restored,
        ]
        for connection in all {
            XCTAssertTrue(connection.message.contains("**"), "\(connection) : rien n'est mis en avant.")
            XCTAssertFalse(connection.spokenMessage.contains("*"), "\(connection) : VoiceOver lirait des étoiles.")
            XCTAssertFalse(connection.message.contains("vocal"), "La file porte aussi des textes et des photos.")
        }
        XCTAssertTrue(HomeConnection.offline(waiting: 1).message.contains("Ton message"))
        XCTAssertTrue(HomeConnection.offline(waiting: 5).message.contains("Tes 5 messages"))
    }
}
