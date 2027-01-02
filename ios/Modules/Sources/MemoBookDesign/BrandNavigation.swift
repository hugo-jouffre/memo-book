import SwiftUI
import UIKit

extension View {
    /// Masque la barre de navigation, et **garde le glissé de retour** qu'elle
    /// emportait avec elle.
    ///
    /// Les écrans qui dessinent leur propre en-tête s'en servent : le profil,
    /// dont la flèche et le titre partagent une ligne, l'accueil d'un voyage,
    /// dont la photo passe sous la barre d'état, et tous ceux qui portent un
    /// ``BrandScreenHeader``. Aucune barre de navigation ne sait faire l'un ou
    /// l'autre — et sur iOS 26, un élément personnalisé de barre est enfermé
    /// d'office dans une pastille de verre qui avale le titre.
    ///
    /// **Le geste est celui du système, pas une imitation** (T347). Barre
    /// masquée, iOS refuse de le commencer ; il était refait ici avec un
    /// `DragGesture` qui ne lisait que sa fin, et la page d'avant n'apparaissait
    /// donc qu'au relâchement. On lui rend la permission de commencer, et il
    /// fait le reste : les deux pages suivent le doigt, et se ravisent avec lui.
    ///
    /// - Parameter previousStep: ce que fait le glissé **au lieu** de quitter
    ///   l'écran, dans un parcours dont la flèche recule d'une étape. `nil`
    ///   quand elle quitte l'écran.
    public func brandHiddenNavigationBar(previousStep: (() -> Void)? = nil) -> some View {
        modifier(BrandHiddenNavigationBar(previousStep: previousStep))
    }
}

private struct BrandHiddenNavigationBar: ViewModifier {
    let previousStep: (() -> Void)?

    func body(content: Content) -> some View {
        content
            .toolbar(.hidden, for: .navigationBar)
            .background {
                BackSwipeKeeper(previousStep: previousStep)
                    .frame(width: 0, height: 0)
                    .accessibilityHidden(true)
            }
    }
}

// MARK: - Le geste du système

/// Un contrôleur vide, posé dans l'écran pour atteindre la pile qui le porte.
private struct BackSwipeKeeper: UIViewControllerRepresentable {
    let previousStep: (() -> Void)?

    func makeUIViewController(context: Context) -> BackSwipeKeeperController {
        BackSwipeKeeperController()
    }

    func updateUIViewController(_ controller: BackSwipeKeeperController, context: Context) {
        controller.previousStep = previousStep
    }
}

private final class BackSwipeKeeperController: UIViewController {
    var previousStep: (() -> Void)?

    override func loadView() {
        view = UIView()
        view.isUserInteractionEnabled = false
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        claim()
    }

    /// Une seconde fois : au premier passage, SwiftUI n'a pas toujours fini de
    /// ranger l'écran dans sa pile.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        claim()
    }

    private func claim() {
        guard let navigationController else { return }
        BackSwipeGate.of(navigationController).add(self)
    }

    func isInside(_ screen: UIViewController) -> Bool {
        var ancestor: UIViewController? = self
        while let current = ancestor {
            if current === screen { return true }
            ancestor = current.parent
        }
        return false
    }
}

/// Décide si le glissé de retour peut commencer, à la place du système — qui
/// répond non dès que la barre est masquée. Un par pile.
///
/// Il tient aussi le glissé **entre deux étapes** d'un même écran. Rien n'y
/// coulisse, il n'y a qu'une page : un second geste de bord, jamais actif en même
/// temps que le premier. Un `DragGesture` ne suffisait pas : il ne voit pas un
/// doigt parti du tout premier point de l'écran.
private final class BackSwipeGate: NSObject, UIGestureRecognizerDelegate {
    private weak var navigationController: UINavigationController?
    private let keepers = NSHashTable<BackSwipeKeeperController>.weakObjects()
    private let stepSwipe = UIScreenEdgePanGestureRecognizer()

    @MainActor private static var key: UInt8 = 0

    /// La pile garde son portier : un `delegate` de geste est une référence
    /// faible, et personne d'autre ne le tiendrait.
    @MainActor static func of(_ navigationController: UINavigationController) -> BackSwipeGate {
        let gate =
            objc_getAssociatedObject(navigationController, &key) as? BackSwipeGate
            ?? BackSwipeGate(navigationController)
        objc_setAssociatedObject(navigationController, &key, gate, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
        navigationController.interactivePopGestureRecognizer?.delegate = gate
        navigationController.interactivePopGestureRecognizer?.isEnabled = true
        return gate
    }

    private init(_ navigationController: UINavigationController) {
        self.navigationController = navigationController
        super.init()
        stepSwipe.edges = .left
        stepSwipe.delegate = self
        stepSwipe.addTarget(self, action: #selector(stepSwiped))
        navigationController.view.addGestureRecognizer(stepSwipe)
    }

    /// Franchement vers la droite, au relâchement : un doigt qui revient sur ses
    /// pas ne change pas d'étape.
    @objc private func stepSwiped(_ swipe: UIScreenEdgePanGestureRecognizer) {
        guard swipe.state == .ended,
            swipe.translation(in: swipe.view).x > 80,
            swipe.velocity(in: swipe.view).x > -100
        else { return }
        previousStep?()
    }

    /// Ce que l'écran du dessus fait du glissé, s'il ne le quitte pas.
    private var previousStep: (() -> Void)? {
        guard let screen = navigationController?.topViewController else { return nil }
        return keepers.allObjects.first { $0.previousStep != nil && $0.isInside(screen) }?.previousStep
    }

    func add(_ keeper: BackSwipeKeeperController) { keepers.add(keeper) }

    /// ⚠️ **Jamais à la racine, ni pendant une transition** : un glissé commencé
    /// sans écran derrière laisse la pile figée, l'app entière avec.
    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard let navigationController,
            navigationController.viewControllers.count > 1,
            navigationController.transitionCoordinator == nil
        else { return false }
        return (gestureRecognizer === stepSwipe) == (previousStep != nil)
    }

    /// Parti du bord, il passe avant les listes et les pages qui glissent sur le
    /// côté ; ailleurs il échoue aussitôt, et elles ne l'attendent pas.
    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldBeRequiredToFailBy other: UIGestureRecognizer
    ) -> Bool {
        other is UIPanGestureRecognizer
    }
}
