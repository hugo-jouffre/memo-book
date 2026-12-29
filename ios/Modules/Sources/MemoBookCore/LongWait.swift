import Foundation

/// **Un chargement long s'explique, partout** (T331, Hugo, 09/12/2026).
///
/// Une roue qui tourne dit « ça travaille » ; au bout de quelques secondes,
/// elle ne dit plus rien. Trois temps, les mêmes pour toute l'app :
///
/// - **moins de 4 s** : rien. Un mot qui paraît puis s'en va aussitôt
///   clignote, et ferait passer pour lent ce qui ne l'est pas ;
/// - **à 4 s** : le mot de l'attente — celui de l'écran s'il en a un plus
///   précis, sinon ``LongWaitCopy/moment`` ;
/// - **à 15 s** : ``LongWaitCopy/veryLong``, partout le même.
///
/// Les écrans ne comptent pas eux-mêmes : `BrandButton` et `.brandLongWait`
/// (`MemoBookDesign`) le font pour eux. Le jumeau Android est `LongWait.kt`.
public enum LongWait: Equatable, Sendable {
    case short
    case long
    case veryLong

    public static let longAfter: Duration = .seconds(4)
    public static let veryLongAfter: Duration = .seconds(15)

    public init(elapsed: Duration) {
        self = switch elapsed {
        case Self.veryLongAfter...: .veryLong
        case Self.longAfter...: .long
        default: .short
        }
    }

    /// Ce qu'on lit à ce moment de l'attente, ou `nil` s'il n'y a rien à dire.
    ///
    /// - Parameter specific: le mot de l'écran, quand il sait ce qu'on attend.
    public func message(_ specific: String? = nil) -> String? {
        switch self {
        case .short: nil
        case .long: specific ?? LongWaitCopy.moment
        case .veryLong: LongWaitCopy.veryLong
        }
    }
}

/// Les mots de l'attente, au même endroit pour qu'ils se ressemblent.
public enum LongWaitCopy {
    public static let moment = "Encore un instant…"
    public static let veryLong = "C’est plus long que prévu, on continue."

    /// « S'abonner » et « Restaurer mes achats » : notre serveur répond en
    /// moins d'une seconde, c'est le store qu'on attend.
    public static let store = "On attend l’App Store…"

    /// **Seulement une fois la carte acceptée** — pendant la saisie, il n'y a
    /// encore aucun paiement à confirmer.
    public static let payment = "On confirme ton paiement…"

    public static func photos(count: Int) -> String {
        count > 1 ? "Tes photos partent…" : "Ta photo part…"
    }
}
