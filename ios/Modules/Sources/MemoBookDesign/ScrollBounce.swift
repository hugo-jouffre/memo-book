import SwiftUI
import UIKit

extension View {
    /// Retire l'élastique de la `ScrollView` qui porte cette vue : le contenu
    /// **s'arrête** à ses deux bouts au lieu de rebondir au-delà.
    ///
    /// SwiftUI ne sait que `scrollBounceBehavior(.basedOnSize)`, qui coupe
    /// l'élastique seulement quand le contenu tient dans le cadre. Dès qu'il
    /// défile, il rebondit — et sur l'écran d'entrée, tirer la carte vers le
    /// haut découvrait ce qu'il y a sous elle (Clara, 17/09/2026). On va donc
    /// chercher l'`UIScrollView` que SwiftUI a posée derrière, et on lui dit
    /// de ne pas rebondir. À poser **sur le contenu** de la `ScrollView`, pas
    /// sur elle : la vue remonte ses parents jusqu'à la trouver.
    public func brandScrollWithoutBounce() -> some View {
        background(ScrollBounceDisabler().frame(width: 0, height: 0))
    }

    /// Garde l'élastique **après la fin** d'une `ScrollView` horizontale, et
    /// le retire **avant son début** (T342). C'est celui du tiroir d'une carte :
    /// l'ouvrir trop loin résiste puis revient, alors qu'une carte fermée ne se
    /// tire pas vers la droite, où il n'y a rien à découvrir.
    ///
    /// UIKit n'a qu'un réglage pour les deux bouts. On le suit donc au
    /// défilement : l'élastique n'est rendu qu'une fois la bande entamée. À
    /// poser **sur le contenu**, comme ``brandScrollWithoutBounce()``.
    ///
    /// - Parameter isEnabled: `false` remet l'arrêt net aux deux bouts — pour
    ///   « Réduire les animations ».
    public func brandScrollBounceAtEndOnly(isEnabled: Bool = true) -> some View {
        background(ScrollEndBouncer(isEnabled: isEnabled).frame(width: 0, height: 0))
    }
}

private struct ScrollEndBouncer: UIViewRepresentable {
    let isEnabled: Bool

    func makeUIView(context: Context) -> Probe { Probe(isEnabled: isEnabled) }

    func updateUIView(_ uiView: Probe, context: Context) {
        uiView.isEnabled = isEnabled
    }

    final class Probe: UIView {
        var isEnabled: Bool {
            didSet { if let scrollView { apply(to: scrollView) } }
        }

        private weak var scrollView: UIScrollView?
        private var observation: NSKeyValueObservation?

        init(isEnabled: Bool) {
            self.isEnabled = isEnabled
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }

        @available(*, unavailable)
        required init?(coder: NSCoder) { fatalError("init(coder:) n’est pas utilisé") }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            observation = nil
            scrollView = nil
            guard window != nil else { return }

            var view: UIView? = superview
            while let current = view, scrollView == nil {
                scrollView = current as? UIScrollView
                view = current.superview
            }
            observation = scrollView?.observe(\.contentOffset, options: [.initial, .new]) {
                [weak self] scrollView, _ in
                // Le défilement se fait sur le fil principal, l'observation
                // aussi : le compilateur ne le sait pas.
                MainActor.assumeIsolated { self?.apply(to: scrollView) }
            }
        }

        private func apply(to scrollView: UIScrollView) {
            let bounces = isEnabled && scrollView.contentOffset.x > 0
            if scrollView.bounces != bounces { scrollView.bounces = bounces }
            // Une fermeture lancée fort arrive ici avec l'élastique encore
            // rendu : elle s'arrête quand même à la carte.
            if scrollView.contentOffset.x < 0 { scrollView.contentOffset.x = 0 }
        }
    }
}

/// La vue UIKit qui, une fois dans la fenêtre, remonte jusqu'à l'`UIScrollView`
/// la plus proche et lui retire son élastique.
private struct ScrollBounceDisabler: UIViewRepresentable {
    func makeUIView(context: Context) -> Probe { Probe() }
    func updateUIView(_ uiView: Probe, context: Context) {}

    final class Probe: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            var view: UIView? = superview
            while let current = view {
                if let scrollView = current as? UIScrollView {
                    scrollView.bounces = false
                    return
                }
                view = current.superview
            }
        }
    }
}
