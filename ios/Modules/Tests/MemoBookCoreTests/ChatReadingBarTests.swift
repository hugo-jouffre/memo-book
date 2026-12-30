import CoreGraphics
import XCTest

@testable import MemoBookCore

/// T339 : la barre d'envoi ne se cache et ne revient plus en boucle au bas du fil.
final class ChatReadingBarTests: XCTestCase {
    /// La barre, mesurée sur un iPhone 17 le 29/12/2026.
    private let footer: CGFloat = 118

    /// Rejoue un geste lent vers le haut depuis le bas du fil, et compte les
    /// fois où la barre part et revient. Quand elle part, il reste d'autant
    /// moins à défiler — c'est ce qui bouclait.
    func testOneSlowGestureHidesTheBarAtMostOnce() {
        var isShown = true
        var changes = 0
        for moved in stride(from: CGFloat(0), through: 600, by: 5) {
            let gap = max(0, isShown ? moved : moved - footer)
            if isShown, moved >= ChatReadingBar.hideDistance,
                ChatReadingBar.canHide(gap: gap, footerHeight: footer) {
                isShown = false
                changes += 1
            } else if !isShown, ChatReadingBar.isAtBottom(gap: gap) {
                isShown = true
                changes += 1
            }
        }
        XCTAssertFalse(isShown)
        XCTAssertEqual(changes, 1)
    }

    func testTheBarStaysWhereItUsedToFlicker() {
        // Les quatre endroits où elle est partie dans le relevé.
        for gap: CGFloat in [67, 135, 146, 154] {
            XCTAssertFalse(ChatReadingBar.canHide(gap: gap, footerHeight: footer))
        }
    }

    /// Partie, elle ne laisse jamais le fil « en bas », quelle que soit sa hauteur.
    func testHidingNeverLandsAtTheBottom() {
        for footer: CGFloat in [0, 60, 118, 260, 420] {
            for gap in stride(from: CGFloat(0), through: 900, by: 1)
            where ChatReadingBar.canHide(gap: gap, footerHeight: footer) {
                XCTAssertFalse(ChatReadingBar.isAtBottom(gap: gap - footer))
            }
        }
    }
}
