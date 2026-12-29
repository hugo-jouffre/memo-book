import MemoBookCore
import SwiftUI

/// Le **mot** d'une attente qui dure — voir ``LongWait`` pour la règle (T331).
///
/// Rien pendant quatre secondes, puis une ligne de texte. À poser à côté d'une
/// roue ; un ``BrandButton`` en chargement le fait déjà tout seul, et un écran
/// en barres d'attente passe par `.brandLongWait(_:)`.
public struct BrandLongWait: View {
    private let isWaiting: Bool
    private let message: String?
    private let color: Color
    private let announces: Bool

    @State private var spoken: String?

    /// - Parameters:
    ///   - isWaiting: le compte repart de zéro chaque fois qu'il redevient vrai.
    ///   - message: ce qu'on attend, si l'écran le sait. `nil` donne le mot
    ///     commun.
    ///   - announces: VoiceOver l'entend au moment où il paraît. À couper là où
    ///     plusieurs attentes se ressemblent côte à côte — les bulles d'un fil —,
    ///     qui le diraient en chœur.
    public init(
        isWaiting: Bool = true,
        message: String? = nil,
        color: Color = MemoBookColor.inkMuted,
        announces: Bool = true
    ) {
        self.isWaiting = isWaiting
        self.message = message
        self.color = color
        self.announces = announces
    }

    public var body: some View {
        // Une pile et non un `Group` : vide, elle existe encore, et c'est elle
        // qui porte le compte.
        ZStack {
            if let spoken {
                Text(spoken)
                    .font(MemoBookFont.caption)
                    .foregroundStyle(color)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .transition(.opacity)
            }
        }
        .longWaitMessage($spoken, isWaiting: isWaiting, message: message, announces: announces)
    }
}

extension View {
    /// Le mot d'une attente, posé en bas d'un écran dont les valeurs ne sont
    /// pas encore arrivées (T331).
    ///
    /// Par-dessus et non dans la page : rien ne bouge quand il paraît, ni
    /// quand la page se remplit. Il ne prend aucun geste.
    ///
    /// - Parameters:
    ///   - clearance: la place à laisser sous lui, pour un écran qui a un
    ///     bouton en pied.
    ///   - announces: voir ``BrandLongWait``.
    public func brandLongWait(
        _ isWaiting: Bool,
        message: String? = nil,
        clearance: CGFloat = MemoBookSpacing.m,
        announces: Bool = true
    ) -> some View {
        modifier(
            ScreenLongWait(isWaiting: isWaiting, message: message, clearance: clearance, announces: announces)
        )
    }

    /// Tient le compte d'une attente et pose dans `text` ce qu'il faut lire.
    func longWaitMessage(
        _ text: Binding<String?>,
        isWaiting: Bool,
        message: String?,
        announces: Bool = true
    ) -> some View {
        modifier(LongWaitClock(text: text, isWaiting: isWaiting, message: message, announces: announces))
    }
}

private struct ScreenLongWait: ViewModifier {
    let isWaiting: Bool
    let message: String?
    let clearance: CGFloat
    let announces: Bool

    @State private var spoken: String?

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) {
                if let spoken {
                    Text(spoken)
                        .font(MemoBookFont.label)
                        .foregroundStyle(MemoBookColor.ink)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, MemoBookSpacing.s)
                        .padding(.vertical, MemoBookSpacing.snug)
                        .background(
                            MemoBookColor.surface,
                            in: .rect(cornerRadius: MemoBookSpacing.largeCornerRadius)
                        )
                        .brandShadow(.raised)
                        .padding(.horizontal, MemoBookSpacing.screenMargin)
                        .padding(.bottom, clearance)
                        .allowsHitTesting(false)
                        .transition(.opacity)
                }
            }
            .longWaitMessage($spoken, isWaiting: isWaiting, message: message, announces: announces)
    }
}

private struct LongWaitClock: ViewModifier {
    @Binding var text: String?
    let isWaiting: Bool
    let message: String?
    let announces: Bool

    /// Une autre attente — ou la même qui change d'objet — se recompte.
    private struct Wait: Equatable {
        let isWaiting: Bool
        let message: String?
    }

    func body(content: Content) -> some View {
        content.task(id: Wait(isWaiting: isWaiting, message: message)) {
            say(nil)
            guard isWaiting else { return }
            do {
                try await Task.sleep(for: LongWait.longAfter)
                say(LongWait.long.message(message))
                try await Task.sleep(for: LongWait.veryLongAfter - LongWait.longAfter)
                say(LongWait.veryLong.message(message))
            } catch {
                // L'attente est finie, ou l'écran est parti.
            }
        }
    }

    /// Le mot paraît en fondu, et VoiceOver l'entend : il n'a pas la roue.
    private func say(_ words: String?) {
        guard text != words else { return }
        withAnimation(.easeOut(duration: 0.25)) { text = words }
        if announces, let words { AccessibilityNotification.Announcement(words).post() }
    }
}

#Preview("Attente longue") {
    VStack(spacing: MemoBookSpacing.m) {
        ProgressView()
        BrandLongWait()
        BrandButton("Payer", isLoading: true, fillsWidth: true) {}
    }
    .padding(MemoBookSpacing.screenMargin)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(MemoBookColor.background)
    .brandLongWait(true)
}
