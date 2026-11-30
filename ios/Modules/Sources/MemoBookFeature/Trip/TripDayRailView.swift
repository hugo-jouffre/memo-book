import MemoBookCore
import MemoBookDesign
import SwiftUI

/// Le repère dans lequel les cartes d'étape se mesurent (T294) : celui de
/// l'écran, et non celui du contenu défilant — c'est la place **à l'écran**
/// qui dit où l'on en est, pas la place dans le récit.
enum TripScreenSpace {
    static let name = "tripScreen"

    /// **La ligne de lecture** : une étape qui l'a franchie est celle qu'on
    /// lit.
    ///
    /// ⚠️ **Au milieu de l'écran, et non sous les commandes** (corrigé le
    /// 30/11/2026, à la première vérification de Hugo). Posée sous les
    /// commandes, à environ 143 pt, elle n'était **jamais franchie** : avec
    /// la couverture fixe, les étapes commencent vers 500 pt du haut, et la
    /// page ne défile pas de 360 pt de plus pour les y amener. La règle
    /// répondait donc toujours « la première », et le curseur ne bougeait
    /// pas.
    ///
    /// À 55 % de la hauteur, les trois étapes du jeu d'essai la franchissent
    /// toutes les trois au cours du défilement — et un carnet de cent
    /// journées se comporte pareil, puisque la mesure est relative à l'écran.
    ///
    /// ⚠️ **La hauteur est reçue, pas lue ici.** ``DeviceScreen`` vit sur
    /// l'acteur principal, et cette énumération n'y est pas — toutes ses
    /// autres lectures dans l'app se font depuis une vue. Le repère porte
    /// donc la règle, la vue fournit la mesure, comme ``TripDayRail`` côté
    /// `MemoBookCore`.
    static func readingLine(screenHeight: CGFloat) -> CGFloat { screenHeight * 0.55 }
}

/// **Le rail des jours**, à droite de l'accueil d'un voyage (T294,
/// 30/11/2026).
///
/// Il se lit, il ne se touche pas (Hugo, 30/11/2026) : il dit où l'on en est
/// dans le voyage pendant qu'on fait défiler les étapes.
///
/// ⚠️ **Un curseur, et non un cran par étape.** Le carnet de référence porte
/// cent journées ; cent crans sur la hauteur d'un SE font six points chacun,
/// et le rail devient une trame grise illisible. Un trait et un curseur se
/// lisent pareil à trois étapes et à cent, et ne demandent aucune mise en
/// page à recalculer.
///
/// La règle qui décide de l'étape en avant est dans ``TripDayRail``, côté
/// `MemoBookCore` : c'est la seule part qui se teste sans écran, et elle est
/// commune aux deux apps.
struct TripDayRailView: View {
    /// Les étapes affichées, dans l'ordre où l'écran les montre.
    let steps: [TripStep]

    /// Celle que le rail met en avant.
    let activeId: String?

    /// La hauteur du trait. Assez long pour que le curseur ait du chemin,
    /// assez court pour ne pas border l'écran entier.
    private static let length: CGFloat = 132
    private static let width: CGFloat = 3

    private var index: Int? {
        guard let activeId else { return nil }
        return steps.firstIndex { $0.id == activeId }
    }

    /// Où le curseur se pose, de 0 en haut à 1 en bas.
    ///
    /// Une seule étape le pose en haut plutôt qu'au milieu : il n'y a nulle
    /// part où aller, et un curseur centré laisserait croire qu'il reste du
    /// voyage au-dessus.
    private var progress: CGFloat {
        guard let index, steps.count > 1 else { return 0 }
        return CGFloat(index) / CGFloat(steps.count - 1)
    }

    var body: some View {
        // Sous deux étapes, le rail n'apprend rien : il dirait « tu es à la
        // seule étape du voyage ».
        if steps.count > 1 {
            HStack(spacing: MemoBookSpacing.xs) {
                label
                track
            }
            .padding(.trailing, MemoBookSpacing.screenMargin)
            // Il se lit, il ne se touche pas : il ne doit donc rien prendre au
            // défilement qui passe dessous.
            .allowsHitTesting(false)
            // VoiceOver lit déjà chaque carte d'étape, et le rail ne dirait
            // rien de plus que ce qu'il montre.
            .accessibilityHidden(true)
        }
    }

    @ViewBuilder
    private var label: some View {
        if let index {
            Text("\(steps[index].number)")
                .font(MemoBookFont.caption)
                .foregroundStyle(MemoBookColor.ink.opacity(0.55))
                .monospacedDigit()
                // Le nombre ne doit pas faire sauter le rail d'un chiffre à
                // deux : la place de trois chiffres est réservée d'avance.
                .frame(minWidth: 22, alignment: .trailing)
        }
    }

    private var track: some View {
        ZStack(alignment: .top) {
            Capsule()
                .fill(MemoBookColor.ink.opacity(0.12))
                .frame(width: Self.width, height: Self.length)

            Capsule()
                .fill(MemoBookColor.action)
                .frame(width: Self.width, height: thumbLength)
                .offset(y: (Self.length - thumbLength) * progress)
        }
        .frame(width: Self.width, height: Self.length)
        .animation(.smooth(duration: 0.2), value: progress)
    }

    /// Le curseur grandit quand le voyage est court : à trois étapes, un
    /// curseur d'un tiers du trait se lit ; le même à cent étapes serait un
    /// point perdu.
    private var thumbLength: CGFloat {
        guard steps.count > 1 else { return Self.length }
        return max(18, Self.length / CGFloat(steps.count))
    }
}
